# Keep Razorpay Android SDK and checkout callbacks
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
-dontwarn com.razorpay.**
-keep class com.razorpay.** { *; }
-keepclasseswithmembers class * {
  public void onPayment*(...);
}

# Keep WebView / @JavascriptInterface bridges (model_viewer_plus & Razorpay WebView)
-keepclassmembers class * {
  @android.webkit.JavascriptInterface <methods>;
}
-keep class io.flutter.plugins.webviewflutter.** { *; }
-dontwarn io.flutter.plugins.webviewflutter.**

# Keep Firebase Auth / Play Services / App classes used via reflection
-keep class com.google.firebase.** { *; }
-keep class com.google.android.gms.** { *; }
-keep class com.draughtsmanstudio.archi_draft.** { *; }
-dontwarn com.google.errorprone.annotations.**
-dontwarn javax.annotation.**
