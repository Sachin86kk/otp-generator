package app.pinpost;

import android.app.Activity;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.hardware.biometrics.*;
import android.net.Uri;
import android.os.*;
import android.security.keystore.*;
import android.util.Base64;
import android.view.*;
import android.webkit.*;
import java.io.*;
import java.security.KeyStore;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

public final class Main extends Activity {
 private static final String HOST="https://otp-generator.sachin76kk.workers.dev", HOME=HOST+"/auth/", ALIAS="pinpost.device";
 private WebView view;
 private PermissionRequest camera;
 private String backup;
 private ValueCallback<Uri[]> chooser;
 private SharedPreferences prefs;
 private CancellationSignal cancel;
 @Override public void onCreate(Bundle b){
  super.onCreate(b);
  prefs=getSharedPreferences("local",MODE_PRIVATE);
  getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
  view=new WebView(this);
  view.setBackgroundColor(Color.rgb(242,246,244));
  view.setOnApplyWindowInsetsListener((v,w)->{
   android.graphics.Insets insets=w.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());
   v.setPadding(insets.left,insets.top,insets.right,insets.bottom);return WindowInsets.CONSUMED;
  });
  WebSettings settings=view.getSettings();
  settings.setJavaScriptEnabled(true);
  settings.setDomStorageEnabled(true);
  settings.setAllowFileAccess(false);
  settings.setAllowContentAccess(false);
  settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
  view.setWebViewClient(new WebViewClient(){
   @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){
    if(r.getUrl().toString().equals(HOST+"/"))startActivity(new Intent(Intent.ACTION_VIEW,r.getUrl()));
    return true;
   }
   @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
    String u=r.getUrl().toString();
    if(!r.isForMainFrame()&&u.matches(HOST.replace(".","\\.")+"/sync/(status|login|logout|vault)"))return null;
    try{
     if(u.equals(HOME)&&r.isForMainFrame()){
      WebResourceResponse html=new WebResourceResponse("text/html","UTF-8",getAssets().open("index.html"));
      html.setResponseHeaders(java.util.Collections.singletonMap("Content-Security-Policy","default-src 'none'; script-src 'unsafe-inline' 'self'; connect-src 'self'; style-src 'unsafe-inline'; img-src 'self'; media-src blob: 'self'; base-uri 'none'; form-action 'none'"));
      return html;
     }
     if(u.equals(HOME+"192.png"))return new WebResourceResponse("image/png",null,getAssets().open("192.png"));
     if(u.equals(HOME+"qr.js"))return new WebResourceResponse("application/javascript","UTF-8",getAssets().open("qr.js"));
    }catch(Exception ignored){}
    return new WebResourceResponse("text/plain","UTF-8",new ByteArrayInputStream(new byte[0]));
   }
  });
  view.setWebChromeClient(new WebChromeClient(){
   @Override public void onPermissionRequest(PermissionRequest r){
    if(!r.getOrigin().toString().replaceAll("/$","").equals(HOST)||!java.util.Arrays.asList(r.getResources()).contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)){r.deny();return;}
    if(checkSelfPermission("android.permission.CAMERA")==PackageManager.PERMISSION_GRANTED)r.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
    else{camera=r;requestPermissions(new String[]{"android.permission.CAMERA"},5);}
   }
   @Override public void onPermissionRequestCanceled(PermissionRequest r){if(camera==r)camera=null;}
   @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> cb,FileChooserParams params){
    if(chooser!=null)chooser.onReceiveValue(null);
    chooser=cb;startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"),4);return true;
   }
  });
  view.addJavascriptInterface(new Bridge(),"PinpostAndroid");
  setContentView(view);view.loadUrl(HOME);
 }
 @Override public void onRequestPermissionsResult(int i,String[] p,int[] res){
  if(i==5&&camera!=null){
   if(res.length>0&&res[0]==0)camera.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});else camera.deny();
   camera=null;
  }
 }
 @Override protected void onNewIntent(Intent i){
  super.onNewIntent(i);
  String s=i.getStringExtra("result");
  if(s!=null&&s.length()<5000&&s.startsWith("state=a"))js("finishLogin",s);
 }
 private void js(String name,String val){view.evaluateJavascript(name+"("+JSONObject.quote(val)+")",null);}
 @Override protected void onActivityResult(int i,int result,Intent data){
  super.onActivityResult(i,result,data);
  Uri uri=result==RESULT_OK&&data!=null?data.getData():null;
  if(uri!=null&&!"content".equals(uri.getScheme()))uri=null;
  if(i==4&&chooser!=null){chooser.onReceiveValue(uri==null?null:new Uri[]{uri});chooser=null;}
  if(i==3&&backup!=null){
   if(uri!=null)try(OutputStream out=getContentResolver().openOutputStream(uri)){
    out.write(backup.getBytes("UTF-8"));js("note","Encrypted backup saved");
   }catch(Exception ex){js("note","Backup failed");}
   backup=null;
  }
 }
 private KeyStore store()throws Exception{KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);return ks;}
 public final class Bridge{
  @JavascriptInterface public void login(String url){
   if(url.startsWith("https://accounts.google.com/o/oauth2/v2/auth?"))runOnUiThread(()->startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(url))));
  }
  @JavascriptInterface public void backup(String data){
   runOnUiThread(()->{backup=data;startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/json").putExtra(Intent.EXTRA_TITLE,"pinpost-backup.json"),3);});
  }
  @JavascriptInterface public void enable(String value){runOnUiThread(()->prompt(value));}
  @JavascriptInterface public void unlock(){runOnUiThread(()->prompt(null));}
  @JavascriptInterface public void clearBio(){prefs.edit().clear().apply();try{store().deleteEntry(ALIAS);}catch(Exception ignored){}}
 }
 private void prompt(String value){
  try{
   Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
   if(value!=null){
    KeyGenerator generator=KeyGenerator.getInstance("AES","AndroidKeyStore");
    generator.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
     .setKeySize(256).setBlockModes("GCM").setEncryptionPaddings("NoPadding")
     .setUserAuthenticationRequired(true).setUserAuthenticationParameters(0,KeyProperties.AUTH_BIOMETRIC_STRONG)
     .setInvalidatedByBiometricEnrollment(true).build());
    cipher.init(Cipher.ENCRYPT_MODE,generator.generateKey());
   }else cipher.init(Cipher.DECRYPT_MODE,store().getKey(ALIAS,null),new GCMParameterSpec(128,Base64.decode(prefs.getString("iv",""),2)));
   cancel=new CancellationSignal();
   new BiometricPrompt.Builder(this).setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
    .setTitle(value==null?"Unlock Pinpost":"Enable biometric unlock")
    .setNegativeButton("Cancel",getMainExecutor(),(d,w)->js("bioResult","")).build()
    .authenticate(new BiometricPrompt.CryptoObject(cipher),cancel,getMainExecutor(),new BiometricPrompt.AuthenticationCallback(){
     @Override public void onAuthenticationError(int code,CharSequence msg){js("bioResult","");}
     @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult r){
      try{
       Cipher c=r.getCryptoObject().getCipher();
       byte[] result=c.doFinal(Base64.decode(value==null?prefs.getString("wrapped",""):value,2));
       if(value!=null){
        if(!prefs.edit().putString("wrapped",Base64.encodeToString(result,2)).putString("iv",Base64.encodeToString(c.getIV(),2)).commit())throw new IOException();
        js("bioResult","enabled");
       }else js("bioResult",Base64.encodeToString(result,2));
      }catch(Exception e){js("bioResult","");}
     }
    });
  }catch(Exception e){js("bioResult","");}
 }
 @Override protected void onStop(){super.onStop();if(view!=null)view.evaluateJavascript("if(typeof lock==='function')lock()",null);}
 @Override protected void onDestroy(){if(cancel!=null)cancel.cancel();view.destroy();super.onDestroy();}
}
