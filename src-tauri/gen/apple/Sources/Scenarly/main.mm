#include "bindings/bindings.h"

#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>
#import <objc/runtime.h>
#import <objc/message.h>

// Remove the keyboard's input accessory bar, and the hardware-keyboard shortcuts
// bar with it, for the web view.
//
// When a web `contenteditable` is focused, iOS attaches an accessory view above
// the on-screen keyboard (the rounded QuickType / suggestions strip). Native
// writing apps like WriterDuet and Google Docs don't show it, so their keyboard
// sits flush with square corners. WKWebView renders its editable content in a
// private `WKContentView`; overriding that view's `inputAccessoryView` getter to
// return nil suppresses the bar so our editor's keyboard is flush too. The class
// is resolved at runtime by name, so no private symbol is linked against.
//
// The editor supplies its own replacements for everything these bars offered —
// undo/redo, formatting, the element picker — in [EditorBottomBar], which is why
// none of this is a loss. Note the system's undo could never have driven this
// editor's history anyway: it is a Yjs UndoManager, not WebKit's undo stack.
static id scenarlyNoInputAccessoryView(id self, SEL _cmd) { return nil; }

// Emptying the accessory view alone is only half the job on iPad.
//
// The shortcuts bar iOS shows when a *hardware* keyboard is attached is not the
// accessory view but the assistant item hosted in the same place, so nil-ing the
// former leaves the latter drawn but unreachable: it has no accessory view to be
// hosted in, so its buttons — the globe, the dismiss-keyboard chevron — swallow
// taps and do nothing. iOS also goes on reserving the strip for it, which is the
// ~173px of "covered" viewport that has nothing visible in it (measured on an
// iPad Pro 12.9"; see KEYBOARD_MIN_HEIGHT, which exists to ignore that residue).
//
// So clear the assistant item's button groups too. The original implementation
// still supplies the item — UIKit hands out one instance per responder and
// expects to keep seeing it — and only its contents are emptied.
static IMP scenarlyAssistantItemOriginal = NULL;

static id scenarlyEmptyInputAssistantItem(id self, SEL _cmd) {
	if (!scenarlyAssistantItemOriginal) return nil;
	UITextInputAssistantItem *item =
		((UITextInputAssistantItem *(*)(id, SEL))scenarlyAssistantItemOriginal)(self, _cmd);
	item.leadingBarButtonGroups = @[];
	item.trailingBarButtonGroups = @[];
	return item;
}

// Let script focus on the editor raise the keyboard.
//
// WebKit only starts an input session (keyboard + caret) for a focus() that it
// judges "user initiated". From iOS 27 the second tap of a double tap is no
// longer judged so: WebKit dispatches it as a double click, and a focus() run
// from it — in the click, or even straight in its touchend — focuses the editor
// (focusin fires, document.activeElement is the editor, and it stays so) but no
// keyboard and no caret appear. The reader's double-tap-to-edit relies on
// exactly that focus (DocumentEditorPanel handleReaderTap), and a single tap
// right after did bring the keyboard up, confirming the element was focused and
// editable all along. Measured on-device, Nov 2026: WebKit reports that focus
// with isUserInitiated=NO, and answering "allow" below brings the keyboard up.
//
// WebKit asks its private input delegate (`_inputDelegate`, protocol
// `_WKInputDelegate`) whether a focus should start an input session before it
// applies its own rule. Answering "allow" for contenteditable elements — the
// screenplay/document editors — restores the keyboard there. Every other kind of
// field gets "auto", i.e. WebKit's default, so a stray programmatic focus on an
// <input> still won't pop the keyboard unasked. On phone the editors are only
// contenteditable in edit mode (reader mode is contenteditable=false), where a
// keyboard is what the user asked for anyway.
//
// Everything is resolved by name at runtime, like the patches above: no private
// symbol is linked against, and if a future WebKit drops these hooks nothing
// breaks — the delegate is simply never consulted.
typedef NS_ENUM(NSInteger, ScenarlyFocusStartsInputSessionPolicy) {
	ScenarlyFocusPolicyAuto = 0,  // _WKFocusStartsInputSessionPolicyAuto
	ScenarlyFocusPolicyAllow = 1, // _WKFocusStartsInputSessionPolicyAllow
};
static const NSInteger ScenarlyInputTypeContentEditable = 1; // WKInputTypeContentEditable

static BOOL scenarlyIsContentEditable(id info) {
	SEL typeSel = NSSelectorFromString(@"type");
	if (![info respondsToSelector:typeSel]) return NO;
	NSInteger type = ((NSInteger (*)(id, SEL))objc_msgSend)(info, typeSel);
	return type == ScenarlyInputTypeContentEditable;
}

@interface ScenarlyInputDelegate : NSObject
@end

@implementation ScenarlyInputDelegate
// Current WebKit (iOS 12+).
- (NSInteger)_webView:(id)webView decidePolicyForFocusedElement:(id)info {
	return scenarlyIsContentEditable(info) ? ScenarlyFocusPolicyAllow : ScenarlyFocusPolicyAuto;
}
@end

// The web view only holds its input delegate weakly; this keeps ours alive.
static ScenarlyInputDelegate *scenarlyInputDelegate = nil;
static IMP scenarlyDidMoveToWindowOriginal = NULL;

// Tell the page about each keyboard slide the moment it starts.
//
// The page only sees the keyboard through the visual viewport, and WebKit moves
// that in a few late steps across the slide, the last one well after the keyboard
// has stopped. Chrome that waits on it — the bar riding the keyboard,
// [EditorBottomBar] — turned up late on the way up and lingered on the way down.
// UIKit knows before a slide begins where the keyboard will end up and how long it
// will take, so that is relayed as one `scenarly:keyboard` window event per slide
// (see src/lib/editor/native-keyboard.ts):
//   height   — px the keyboard will cover at the bottom of the web view; 0 when
//              it is leaving, or not docked to the bottom edge (a floating or
//              split iPad keyboard sits over the middle of the page instead)
//   duration — length of the slide, ms
//
// WillChangeFrame rather than WillShow/WillHide: it comes for both of those and
// also for a change of height while up (emoji keyboard, predictive bar), always
// carrying the end frame.
static __weak WKWebView *scenarlyKeyboardWebView = nil;

static void scenarlyRelayKeyboardFrame(NSNotification *note) {
	WKWebView *webView = scenarlyKeyboardWebView;
	if (!webView) return;
	// Keyboard frames are in the coordinates of the screen the keyboard is on,
	// which iOS 16.1+ hands over as the notification's object.
	UIScreen *screen = [note.object isKindOfClass:[UIScreen class]] ? (UIScreen *)note.object
	                                                                 : webView.window.windowScene.screen;
	if (!screen) return;

	NSDictionary *info = note.userInfo;
	CGRect end = [info[UIKeyboardFrameEndUserInfoKey] CGRectValue];
	NSTimeInterval duration = [info[UIKeyboardAnimationDurationUserInfoKey] doubleValue];

	CGRect keyboard = [webView convertRect:end fromCoordinateSpace:screen.coordinateSpace];
	CGRect bounds = webView.bounds;
	CGFloat height = 0;
	// Docked means reaching the web view's bottom edge. A keyboard on its way out
	// ends below that edge and so comes out at 0 here too.
	if (!CGRectIsEmpty(keyboard) && CGRectGetMaxY(keyboard) >= CGRectGetMaxY(bounds) - 1) {
		CGFloat top = MAX(CGRectGetMinY(keyboard), CGRectGetMinY(bounds));
		height = MAX(0, CGRectGetMaxY(bounds) - top);
	}

	NSString *js = [NSString stringWithFormat:
		@"window.dispatchEvent(new CustomEvent('scenarly:keyboard',{detail:{height:%.1f,duration:%.0f}}))",
		height, duration * 1000.0];
	[webView evaluateJavaScript:js completionHandler:nil];
}

// The web view to tell is the one in a window; wry makes one per app.
static void scenarlyTrackKeyboardFor(WKWebView *webView) {
	if (webView.window) scenarlyKeyboardWebView = webView;
	static dispatch_once_t once;
	dispatch_once(&once, ^{
		// No queue: keyboard notifications are posted on the main thread, and
		// running the block right there gets the event to the page before the
		// slide is under way rather than a run-loop turn into it.
		[[NSNotificationCenter defaultCenter] addObserverForName:UIKeyboardWillChangeFrameNotification
		                                                  object:nil
		                                                   queue:nil
		                                              usingBlock:^(NSNotification *note) {
			scenarlyRelayKeyboardFrame(note);
		}];
	});
}

// WKWebView instances are created by wry, out of reach from here, so the
// delegate is attached — and the keyboard relay pointed at it — as each one
// enters a window.
static void scenarlyWebViewDidMoveToWindow(id self, SEL _cmd) {
	if (scenarlyDidMoveToWindowOriginal) ((void (*)(id, SEL))scenarlyDidMoveToWindowOriginal)(self, _cmd);
	scenarlyTrackKeyboardFor((WKWebView *)self);
	SEL setter = NSSelectorFromString(@"_setInputDelegate:");
	if (![self respondsToSelector:setter]) return;
	if (!scenarlyInputDelegate) scenarlyInputDelegate = [ScenarlyInputDelegate new];
	((void (*)(id, SEL, id))objc_msgSend)(self, setter, scenarlyInputDelegate);
}

@interface ScenarlyKeyboardPatch : NSObject
@end

@implementation ScenarlyKeyboardPatch
+ (void)load {
	Class cls = NSClassFromString(@"WKContentView");
	if (!cls) return;

	SEL sel = @selector(inputAccessoryView);
	Method existing = class_getInstanceMethod(cls, sel);
	const char *types = existing ? method_getTypeEncoding(existing) : "@@:";
	// class_replaceMethod adds the override to WKContentView when the method is
	// only inherited, or replaces it when the class already defines it.
	class_replaceMethod(cls, sel, (IMP)scenarlyNoInputAccessoryView, types);

	// Captured *before* replacing, so the override calls the real implementation
	// rather than itself. Inherited from UIResponder, hence the capture rather
	// than a super-call.
	SEL assistantSel = @selector(inputAssistantItem);
	Method assistant = class_getInstanceMethod(cls, assistantSel);
	if (assistant) {
		scenarlyAssistantItemOriginal = method_getImplementation(assistant);
		class_replaceMethod(cls, assistantSel, (IMP)scenarlyEmptyInputAssistantItem,
		                    method_getTypeEncoding(assistant));
	}

	// Attach the input delegate (see ScenarlyInputDelegate) to every web view.
	Class webViewClass = NSClassFromString(@"WKWebView");
	SEL moveSel = @selector(didMoveToWindow);
	Method move = webViewClass ? class_getInstanceMethod(webViewClass, moveSel) : NULL;
	if (move) {
		// Captured before replacing; may be UIView's when WKWebView doesn't
		// override it, which the replacement then calls just the same.
		scenarlyDidMoveToWindowOriginal = method_getImplementation(move);
		class_replaceMethod(webViewClass, moveSel, (IMP)scenarlyWebViewDidMoveToWindow,
		                    method_getTypeEncoding(move));
	}
}
@end

int main(int argc, char * argv[]) {
	ffi::start_app();
	return 0;
}
