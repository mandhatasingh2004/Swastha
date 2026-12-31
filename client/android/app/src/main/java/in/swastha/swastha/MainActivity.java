package in.swastha.swastha;

import android.app.Activity;
import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.*;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.WindowManager;
import java.io.*;
import java.util.Arrays;
import io.flutter.embedding.android.FlutterActivity;
import io.flutter.embedding.engine.FlutterEngine;
import io.flutter.plugin.common.MethodChannel;

public class MainActivity extends FlutterActivity {
    private final Handler main = new Handler(Looper.getMainLooper());
    private MethodChannel.Result pending;
    private byte[] pdf;
    private LocationManager manager;
    private final Runnable timeout = () -> finishRequest(null,"Location unavailable. Search by city instead.");
    private final LocationListener listener = new LocationListener(){
        public void onLocationChanged(Location location) {
            finishRequest(Arrays.asList(location.getLatitude(),location.getLongitude()),null);
        }
        public void onStatusChanged(String provider,int status,Bundle extras){}
        public void onProviderEnabled(String provider){}
        public void onProviderDisabled(String provider){}
    };
    private void finishRequest(Object value,String error) {
        main.removeCallbacks(timeout);
        if(manager!=null) {manager.removeUpdates(listener); manager=null;}
        pdf=null;
        MethodChannel.Result result=pending;
        pending=null;
        if(result==null)return;
        if(error==null)result.success(value);else result.error("device",error,null);
    }
    private void locate(){
        try {
            if(checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)!=PackageManager.PERMISSION_GRANTED){
                requestPermissions(new String[]{Manifest.permission.ACCESS_COARSE_LOCATION},43);
                return;
            }
            manager=(LocationManager)getSystemService(LOCATION_SERVICE);
            manager.requestSingleUpdate(LocationManager.NETWORK_PROVIDER,listener,Looper.getMainLooper());
            main.postDelayed(timeout,15000);
        } catch(Exception e){timeout.run();}
    }
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] grants){
        super.onRequestPermissionsResult(code,permissions,grants);
        if(code==43 && pending!=null){
            if(grants.length>0 && grants[0]==PackageManager.PERMISSION_GRANTED)locate();
            else finishRequest(null,"Location permission denied. Search by city instead.");
        }
    }
    @Override public void configureFlutterEngine(FlutterEngine engine) {
        super.configureFlutterEngine(engine);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        new MethodChannel(engine.getDartExecutor().getBinaryMessenger(),"swastha/device")
          .setMethodCallHandler((call,result)->{
            if(pending!=null){result.error("busy","Complete the previous action first.",null);return;}
            pending=result;
            try {
                switch(call.method) {
                    case "update": update((String)call.arguments);break;
                    case "version": finishRequest(getPackageManager().getPackageInfo(getPackageName(),0).versionCode,null);break;
                    case "open":
                        Uri uri=Uri.parse((String)call.arguments);
                        boolean phone="tel:112".equals(uri.toString());
                        if(!phone&&!"https".equals(uri.getScheme()))throw new IllegalArgumentException();
                        startActivity(new Intent(phone?Intent.ACTION_DIAL:Intent.ACTION_VIEW,uri));
                        finishRequest(true,null);break;
                    case "pick":
                        startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*")
                          .putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"application/pdf","image/jpeg","image/png","image/webp"})
                          .addCategory(Intent.CATEGORY_OPENABLE),41);break;
                    case "save":
                        pdf=(byte[])call.arguments;
                        startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/pdf")
                          .putExtra(Intent.EXTRA_TITLE,"Swastha-record.pdf").addCategory(Intent.CATEGORY_OPENABLE),42);break;
                    case "locate":locate();break;
                    default:pending=null;result.notImplemented();
                }
            }catch(Exception e){finishRequest(null,"This action is unavailable on your device.");}
          });
    }
    @Override protected void onActivityResult(int code,int status,Intent data){
        super.onActivityResult(code,status,data);
        if((code!=41&&code!=42)||pending==null)return;
        if(status!=Activity.RESULT_OK||data==null||data.getData()==null){finishRequest(null,null);return;}
        final Uri uri=data.getData();
        final byte[] content=pdf;
        new Thread(()->{
            try{
                if(code==42){
                    try(OutputStream stream=getContentResolver().openOutputStream(uri,"wt")){stream.write(content);}
                    main.post(()->finishRequest(true,null));
                }else{
                    try(InputStream stream=getContentResolver().openInputStream(uri)){
                        ByteArrayOutputStream out=new ByteArrayOutputStream();
                        byte[] block=new byte[16384];int n;
                        while((n=stream.read(block))!=-1){
                            if(out.size()+n>4194304){main.post(()->finishRequest(null,"Choose a file up to 4 MB."));return;}
                            out.write(block,0,n);
                        }
                        main.post(()->finishRequest(out.toByteArray(),null));
                    }
                }
            }catch(Exception e){main.post(()->finishRequest(null,"Could not access this file."));}
        }).start();
    }
    @Override public void onDestroy(){
        if(pending!=null)finishRequest(null,"Activity closed.");
        super.onDestroy();
    }
    // Private distribution only. Android requires explicit user confirmation.
    @SuppressWarnings("deprecation")
    private void update(String digest) throws Exception {
        if (!digest.matches("[a-f0-9]{64}")) throw new IllegalArgumentException();
        if (android.os.Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
            startActivity(new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + getPackageName())));
            finishRequest(false,null);
            return;
        }
        new Thread(() -> {
            try {
                java.io.File dir = new java.io.File(getCacheDir(),"updates");
                dir.mkdirs();
                java.io.File apk = new java.io.File(dir,"patient.apk");
                java.net.HttpURLConnection conn = (java.net.HttpURLConnection)
                    new java.net.URL("https://swastha.up.railway.app/api/mobile/apk").openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(30000);
                java.security.MessageDigest sha = java.security.MessageDigest.getInstance("SHA-256");
                try {
                    if (conn.getResponseCode()!=200) throw new java.io.IOException();
                    try(InputStream input=conn.getInputStream(); OutputStream output=new java.io.FileOutputStream(apk)){
                        byte[] buffer=new byte[65536];
                        int total=0;
                        for(int n;(n=input.read(buffer))!=-1;){
                            if((total+=n)>125829120) throw new java.io.IOException();
                            output.write(buffer,0,n);
                            sha.update(buffer,0,n);
                        }
                    }
                } finally { conn.disconnect(); }
                if(!String.format("%064x",new java.math.BigInteger(1,sha.digest())).equals(digest)) throw new SecurityException();
                android.content.pm.PackageManager pm=getPackageManager();
                android.content.pm.PackageInfo installed=pm.getPackageInfo(getPackageName(),64);
                android.content.pm.PackageInfo next=pm.getPackageArchiveInfo(apk.getAbsolutePath(),64);
                if(next==null || !getPackageName().equals(next.packageName) || next.versionCode<=installed.versionCode ||
                    installed.signatures==null || installed.signatures.length==0 ||
                    !java.util.Arrays.equals(installed.signatures,next.signatures)) throw new SecurityException();
                Uri content=androidx.core.content.FileProvider.getUriForFile(this,getPackageName()+".updates",apk);
                runOnUiThread(()->{
                    try{
                        startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(content,"application/vnd.android.package-archive")
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
                        finishRequest(true,null);
                    }catch(Exception e){finishRequest(null,"Could not start installer.");}
                });
            }catch(Exception e){runOnUiThread(()->finishRequest(null,"Update failed verification or download."));}
        }).start();
    }
}
