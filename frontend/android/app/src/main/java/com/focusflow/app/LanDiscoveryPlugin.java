package com.focusflow.app;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.util.Map;

@CapacitorPlugin(name = "LanDiscovery")
public class LanDiscoveryPlugin extends Plugin {
    private static final String SERVICE_TYPE = "_focusflow._tcp.";
    private NsdManager nsdManager;
    private NsdManager.DiscoveryListener discoveryListener;
    private boolean isDiscovering = false;

    @PluginMethod
    public void startDiscovery(PluginCall call) {
        try {
            if (nsdManager == null) {
                nsdManager = (NsdManager) getContext().getSystemService(Context.NSD_SERVICE);
            }
            if (nsdManager == null) {
                JSObject ret = new JSObject();
                ret.put("started", false);
                call.resolve(ret);
                return;
            }
            if (isDiscovering) {
                JSObject ret = new JSObject();
                ret.put("started", true);
                call.resolve(ret);
                return;
            }

            discoveryListener = new NsdManager.DiscoveryListener() {
                @Override
                public void onDiscoveryStarted(String regType) {
                    isDiscovering = true;
                }

                @Override
                public void onServiceFound(NsdServiceInfo serviceInfo) {
                    if (serviceInfo == null || nsdManager == null) {
                        return;
                    }
                    try {
                        nsdManager.resolveService(serviceInfo, new NsdManager.ResolveListener() {
                            @Override
                            public void onResolveFailed(NsdServiceInfo info, int errorCode) {
                                // Ignore transient resolution errors
                            }

                            @Override
                            public void onServiceResolved(NsdServiceInfo resolved) {
                                InetAddress host = resolved.getHost();
                                if (host == null) {
                                    return;
                                }
                                String hostAddress = host.getHostAddress();
                                if (hostAddress == null || hostAddress.isEmpty()) {
                                    return;
                                }
                                // Prefer IPv4 addresses for HTTP/WS URLs
                                if (!(host instanceof Inet4Address) && hostAddress.contains(":")) {
                                    return;
                                }
                                String deviceId = "";
                                String hostName = resolved.getServiceName();
                                Map<String, byte[]> attrs = resolved.getAttributes();
                                if (attrs != null) {
                                    byte[] idBytes = attrs.get("deviceId");
                                    if (idBytes != null) {
                                        deviceId = new String(idBytes, StandardCharsets.UTF_8);
                                    }
                                    byte[] hostBytes = attrs.get("hostName");
                                    if (hostBytes != null) {
                                        hostName = new String(hostBytes, StandardCharsets.UTF_8);
                                    }
                                }

                                JSObject payload = new JSObject();
                                payload.put("host", hostAddress);
                                payload.put("port", resolved.getPort());
                                payload.put("url", "http://" + hostAddress + ":" + resolved.getPort());
                                payload.put("deviceId", deviceId);
                                payload.put("hostName", hostName);
                                notifyListeners("desktopDiscovered", payload);
                            }
                        });
                    } catch (Exception ignored) {
                        // Ignore concurrent resolve exceptions on older OEM ROMs
                    }
                }

                @Override
                public void onServiceLost(NsdServiceInfo serviceInfo) {
                    // No-op; circuit breaker handles offline transitions gracefully
                }

                @Override
                public void onDiscoveryStopped(String serviceType) {
                    isDiscovering = false;
                }

                @Override
                public void onStartDiscoveryFailed(String serviceType, int errorCode) {
                    isDiscovering = false;
                    stopInternal();
                }

                @Override
                public void onStopDiscoveryFailed(String serviceType, int errorCode) {
                    isDiscovering = false;
                }
            };

            nsdManager.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, discoveryListener);
            JSObject ret = new JSObject();
            ret.put("started", true);
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("started", false);
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void stopDiscovery(PluginCall call) {
        stopInternal();
        JSObject ret = new JSObject();
        ret.put("stopped", true);
        call.resolve(ret);
    }

    private void stopInternal() {
        if (nsdManager != null && discoveryListener != null) {
            try {
                nsdManager.stopServiceDiscovery(discoveryListener);
            } catch (Exception ignored) {
                // ignore
            }
        }
        discoveryListener = null;
        isDiscovering = false;
    }

    @Override
    protected void handleOnDestroy() {
        stopInternal();
        super.handleOnDestroy();
    }
}
