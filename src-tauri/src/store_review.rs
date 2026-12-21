//! Native OS in-app review prompts for iOS and Android.
//!
//! Neither platform requires any runtime or manifest permission:
//! - iOS presents StoreKit's `SKStoreReviewController.requestReviewInScene:`.
//!   (Apple still ships and honors this Obj-C API on iOS 18+; the newer
//!   `AppStore.requestReview(in:)` is Swift-only and would require an Xcode
//!   bridging target inside the generated `gen/apple/` tree.)
//! - Android invokes `MainActivity.requestInAppReview()`, which runs Google
//!   Play's `ReviewManager` flow on the UI thread.
//!
//! Both OSes silently enforce their own display quotas and may choose not to
//! show a dialog on any given call.

#[cfg(target_os = "ios")]
#[link(name = "StoreKit", kind = "framework")]
extern "C" {}

#[cfg(target_os = "ios")]
#[tauri::command]
pub fn request_in_app_review(app: tauri::AppHandle) -> Result<(), String> {
    use objc2::msg_send;
    use objc2::rc::Retained;
    use objc2::runtime::{AnyClass, NSObject};
    use tauri::Manager;

    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "the main window is gone".to_string())?;

    window
        .with_webview(move |webview| {
            // `with_webview` runs on the main thread, where UIKit & StoreKit belong.
            let view = webview.inner().cast::<NSObject>();
            if view.is_null() {
                return;
            }
            // SAFETY: `view` is a live WKWebView (UIView); `window` returns its UIWindow or nil.
            let ui_window: Option<Retained<NSObject>> = unsafe { msg_send![view, window] };
            let Some(ui_window) = ui_window else {
                return;
            };
            // SAFETY: `ui_window` is a UIWindow; `windowScene` returns its UIWindowScene or nil.
            let scene: Option<Retained<NSObject>> = unsafe { msg_send![&*ui_window, windowScene] };
            let Some(scene) = scene else {
                return;
            };
            let Some(cls) = AnyClass::get(c"SKStoreReviewController") else {
                return;
            };
            // SAFETY: StoreKit class method taking a UIWindowScene* on the main thread.
            unsafe {
                let _: () = msg_send![cls, requestReviewInScene: &*scene];
            }
        })
        .map_err(|e| e.to_string())
}

#[cfg(target_os = "android")]
#[tauri::command]
pub fn request_in_app_review() -> Result<(), String> {
    use jni::objects::{JClass, JObject, JValue};
    use jni::JavaVM;

    let ctx = ndk_context::android_context();
    // SAFETY: `ndk_context` is initialized by Tauri/wry before any command runs.
    let vm = unsafe { JavaVM::from_raw(ctx.vm().cast()) }.map_err(|e| e.to_string())?;
    let mut env = vm.attach_current_thread().map_err(|e| e.to_string())?;

    let clear_err = |env: &mut jni::JNIEnv<'_>, err: jni::errors::Error| -> String {
        if env.exception_check().unwrap_or(false) {
            let _ = env.exception_clear();
        }
        err.to_string()
    };

    // Use the context's ClassLoader instead of FindClass so lookups work from
    // non-main native threads (e.g. Tauri's command thread).
    // SAFETY: `ctx.context()` is the global Android context owned by `ndk_context`.
    let context = unsafe { JObject::from_raw(ctx.context().cast()) };
    let class_loader = env
        .call_method(&context, "getClassLoader", "()Ljava/lang/ClassLoader;", &[])
        .map_err(|e| clear_err(&mut env, e))?
        .l()
        .map_err(|e| clear_err(&mut env, e))?;
    let class_name = env
        .new_string("app.scriptio.staging.MainActivity")
        .map_err(|e| clear_err(&mut env, e))?;
    let activity_class = env
        .call_method(
            &class_loader,
            "loadClass",
            "(Ljava/lang/String;)Ljava/lang/Class;",
            &[JValue::Object(&class_name)],
        )
        .map_err(|e| clear_err(&mut env, e))?
        .l()
        .map_err(|e| clear_err(&mut env, e))?;

    let activity_jclass: JClass<'_> = activity_class.into();
    env.call_static_method(activity_jclass, "requestInAppReview", "()V", &[])
        .map_err(|e| clear_err(&mut env, e))?;

    Ok(())
}
