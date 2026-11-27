namespace JarvisObserver;

/// <summary>Which JARVIS server addresses the Local Agent will talk to.</summary>
internal static class ServerAddress
{
    /// <summary>
    /// https:// anywhere, or plain http:// only to this PC (localhost / 127.0.0.1 / ::1),
    /// so the device token never crosses a network unencrypted.
    /// </summary>
    public static bool IsAllowed(Uri uri) =>
        uri.Scheme == Uri.UriSchemeHttps ||
        (uri.Scheme == Uri.UriSchemeHttp && (uri.IsLoopback || string.Equals(uri.Host, "localhost", StringComparison.OrdinalIgnoreCase)));
}
