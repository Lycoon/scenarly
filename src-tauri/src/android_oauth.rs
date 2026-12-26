//! Reads the single-use `scenarly://oauth-complete?...` deep-link URL captured
//! by `MainActivity` on Android (RFC 8252 direct callback).
//!
//! Zero extra crates: mirrors the JNI lookup pattern in `src/store_review.rs`.

#[cfg(target_os = "android")]
#[tauri::command]
pub fn take_android_oauth_callback() -> Result<Option<String>, String> {
    use jni::objects::{JClass, JObject, JString, JValue};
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
    let result = env
        .call_static_method(
            activity_jclass,
            "takeOAuthCallback",
            "()Ljava/lang/String;",
            &[],
        )
        .map_err(|e| clear_err(&mut env, e))?
        .l()
        .map_err(|e| clear_err(&mut env, e))?;

    if result.is_null() {
        return Ok(None);
    }

    let jstr = JString::from(result);
    let url: String = env
        .get_string(&jstr)
        .map_err(|e| clear_err(&mut env, e))?
        .into();

    Ok(Some(url))
}
