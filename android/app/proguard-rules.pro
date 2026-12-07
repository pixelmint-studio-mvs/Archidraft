# Keep Razorpay Android SDK and checkout callbacks
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod,JavascriptInterface
-dontwarn com.razorpay.**
-keep class com.razorpay.** { *; }
-keep class com.razorpay.**.R$* { *; }
-keepclasseswithmembers class * {
  public void onPayment*(...);
}

# Keep Room database generated implementations (WorkDatabase_Impl), WorkManager & AndroidX Startup under R8 full mode
-keep class * extends androidx.room.RoomDatabase { *; }
-keep @androidx.room.Database class * { *; }
-keep class androidx.room.** { *; }
-keep class androidx.work.** { *; }
-keep class androidx.startup.** { *; }

# Keep Flutter embedding & generated plugin registrant classes
-keep class io.flutter.app.** { *; }
-keep class io.flutter.plugin.** { *; }
-keep class io.flutter.util.** { *; }
-keep class io.flutter.view.** { *; }
-keep class io.flutter.** { *; }
-keep class io.flutter.plugins.** { *; }
-dontwarn com.google.android.play.core.**

# Keep WebView / @JavascriptInterface bridges (Razorpay WebView)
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
