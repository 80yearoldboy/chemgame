# start-local.ps1
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$scriptDir = $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($scriptDir)) {
    $scriptDir = (Get-Location).Path
}
$scriptDir = [System.IO.Path]::GetFullPath($scriptDir)
Set-Location $scriptDir

if (-not (Test-Path (Join-Path $scriptDir "index.html"))) {
    Write-Host "未在当前目录找到 index.html。请把 start.ps1 放到游戏根目录，或先 cd 到游戏目录再运行。" -ForegroundColor Red
    Read-Host "按回车退出"
    exit 1
}

# 找空闲端口
$port = 8787
while ($true) {
    try {
        $probe = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $port)
        $probe.Start()
        $probe.Stop()
        break
    } catch {
        $port++
    }
}

# 读取或询问智谱 Key
$tempDir = $env:TEMP
if ([string]::IsNullOrWhiteSpace($tempDir)) { $tempDir = [System.IO.Path]::GetTempPath() }
$keyFile = Join-Path $tempDir "chemgame_zhipu_key.txt"
$apiKey = $env:ZHIPU_API_KEY
if ([string]::IsNullOrWhiteSpace($apiKey) -and (Test-Path $keyFile)) {
    $saved = Get-Content $keyFile -Raw -ErrorAction SilentlyContinue
    if ($saved) { $apiKey = $saved.Trim().TrimStart([char]0xFEFF) }
}
if ([string]::IsNullOrWhiteSpace($apiKey)) {
    Write-Host "==========================================" -ForegroundColor Cyan
    Write-Host " 分子斗场 本地测试服务器" -ForegroundColor Cyan
    Write-Host "==========================================" -ForegroundColor Cyan
    Write-Host "请输入智谱 API Key；直接回车则跳过（自动使用本地化学引擎）。"
    $inputKey = Read-Host "智谱 API Key"
    if (-not [string]::IsNullOrWhiteSpace($inputKey)) {
        $apiKey = $inputKey.Trim()
        try { [System.IO.File]::WriteAllText($keyFile, $apiKey, (New-Object System.Text.UTF8Encoding($false))) } catch {}
    }
}

$csharp = @'
#pragma warning disable 618
using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;

public class ChemLocalServer
{
    private readonly string rootDir;
    private readonly string apiKey;
    private readonly int port;
    private TcpListener listener;
    private Thread acceptThread;
    private volatile bool running;

    public ChemLocalServer(string rootDir, int port, string apiKey)
    {
        this.rootDir = Path.GetFullPath(rootDir);
        this.port = port;
        this.apiKey = apiKey ?? "";
        try
        {
            ServicePointManager.SecurityProtocol =
                (SecurityProtocolType)3072 | (SecurityProtocolType)768 | (SecurityProtocolType)192;
        }
        catch { }
        ServicePointManager.DefaultConnectionLimit = 32;
    }

    public void Start()
    {
        listener = new TcpListener(IPAddress.Loopback, port);
        listener.Start();
        running = true;
        acceptThread = new Thread(AcceptLoop);
        acceptThread.IsBackground = true;
        acceptThread.Start();
    }

    public void Stop()
    {
        running = false;
        try { if (listener != null) listener.Stop(); } catch { }
    }

    private void AcceptLoop()
    {
        while (running)
        {
            try
            {
                TcpClient client = listener.AcceptTcpClient();
                ThreadPool.QueueUserWorkItem(new WaitCallback(HandleClient), client);
            }
            catch
            {
                if (!running) break;
            }
        }
    }

    private void HandleClient(object state)
    {
        TcpClient client = (TcpClient)state;
        try
        {
            using (client)
            using (NetworkStream stream = client.GetStream())
            {
                stream.ReadTimeout = 15000;
                stream.WriteTimeout = 15000;

                MemoryStream ms = new MemoryStream();
                byte[] buf = new byte[4096];
                int headerEnd = -1;
                int totalRead = 0;
                while (headerEnd < 0 && totalRead < 1024 * 128)
                {
                    int n = stream.Read(buf, 0, buf.Length);
                    if (n <= 0) break;
                    ms.Write(buf, 0, n);
                    totalRead += n;
                    byte[] arr = ms.ToArray();
                    headerEnd = FindHeaderEnd(arr);
                    if (headerEnd >= 0) break;
                }
                if (ms.Length == 0) return;
                byte[] all = ms.ToArray();
                if (headerEnd < 0) return;

                string headerText = Encoding.UTF8.GetString(all, 0, headerEnd);
                string[] lines = headerText.Split(new string[] { "\r\n" }, StringSplitOptions.None);
                if (lines.Length == 0) return;
                string[] reqParts = lines[0].Split(' ');
                if (reqParts.Length < 2) return;
                string method = reqParts[0].ToUpperInvariant();
                string rawTarget = reqParts[1];

                Dictionary<string, string> headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                for (int i = 1; i < lines.Length; i++)
                {
                    int colon = lines[i].IndexOf(':');
                    if (colon > 0)
                    {
                        string k = lines[i].Substring(0, colon).Trim();
                        string v = lines[i].Substring(colon + 1).Trim();
                        headers[k] = v;
                    }
                }

                int contentLength = 0;
                if (headers.ContainsKey("Content-Length"))
                {
                    int.TryParse(headers["Content-Length"], out contentLength);
                }

                int bodyStart = headerEnd + 4;
                byte[] bodyBytes = new byte[Math.Max(0, contentLength)];
                int already = Math.Min(contentLength, Math.Max(0, all.Length - bodyStart));
                if (already > 0) Buffer.BlockCopy(all, bodyStart, bodyBytes, 0, already);
                int remain = contentLength - already;
                while (remain > 0)
                {
                    int n = stream.Read(bodyBytes, already, remain);
                    if (n <= 0) break;
                    already += n;
                    remain -= n;
                }

                string path = rawTarget;
                string query = "";
                int qIdx = path.IndexOf('?');
                if (qIdx >= 0)
                {
                    query = path.Substring(qIdx + 1);
                    path = path.Substring(0, qIdx);
                }
                path = Uri.UnescapeDataString(path);

                if (path == "/api/chat")
                {
                    HandleApiChat(stream, method, bodyBytes);
                    return;
                }
                if (path == "/api/proxy")
                {
                    HandleProxy(stream, query);
                    return;
                }

                if (method != "GET" && method != "HEAD")
                {
                    WriteResponse(stream, 405, "Method Not Allowed", "text/plain; charset=utf-8",
                        Encoding.UTF8.GetBytes("Method Not Allowed"));
                    return;
                }

                ServeStatic(stream, path, method == "HEAD");
            }
        }
        catch
        {
        }
    }

    private int FindHeaderEnd(byte[] data)
    {
        for (int i = 0; i <= data.Length - 4; i++)
        {
            if (data[i] == 13 && data[i + 1] == 10 && data[i + 2] == 13 && data[i + 3] == 10)
                return i;
        }
        return -1;
    }

    private void ServeStatic(NetworkStream stream, string path, bool headOnly)
    {
        if (string.IsNullOrEmpty(path) || path == "/") path = "/index.html";
        string rel = path.TrimStart('/').Replace('/', Path.DirectorySeparatorChar);
        string fullPath = Path.GetFullPath(Path.Combine(rootDir, rel));
        string rootWithSep = rootDir.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
        if (!fullPath.StartsWith(rootWithSep, StringComparison.OrdinalIgnoreCase) &&
            !string.Equals(fullPath, rootDir, StringComparison.OrdinalIgnoreCase))
        {
            WriteResponse(stream, 403, "Forbidden", "text/plain; charset=utf-8",
                Encoding.UTF8.GetBytes("Forbidden"));
            return;
        }
        if (!File.Exists(fullPath))
        {
            WriteResponse(stream, 404, "Not Found", "text/plain; charset=utf-8",
                Encoding.UTF8.GetBytes("Not Found: " + path));
            return;
        }

        byte[] bytes = File.ReadAllBytes(fullPath);
        string ext = Path.GetExtension(fullPath).ToLowerInvariant();
        string mime = "application/octet-stream";
        switch (ext)
        {
            case ".html":
            case ".htm": mime = "text/html; charset=utf-8"; break;
            case ".js":
            case ".mjs": mime = "application/javascript; charset=utf-8"; break;
            case ".css": mime = "text/css; charset=utf-8"; break;
            case ".json": mime = "application/json; charset=utf-8"; break;
            case ".svg": mime = "image/svg+xml"; break;
            case ".png": mime = "image/png"; break;
            case ".jpg":
            case ".jpeg": mime = "image/jpeg"; break;
            case ".ico": mime = "image/x-icon"; break;
            case ".txt":
            case ".md": mime = "text/plain; charset=utf-8"; break;
            case ".wasm": mime = "application/wasm"; break;
        }

        if (headOnly)
        {
            string resp = "HTTP/1.1 200 OK\r\nContent-Type: " + mime +
                          "\r\nContent-Length: " + bytes.Length +
                          "\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n";
            byte[] hb = Encoding.ASCII.GetBytes(resp);
            stream.Write(hb, 0, hb.Length);
        }
        else
        {
            WriteResponse(stream, 200, "OK", mime, bytes);
        }
    }

    private void HandleApiChat(NetworkStream stream, string method, byte[] bodyBytes)
    {
        if (method == "OPTIONS")
        {
            string resp = "HTTP/1.1 204 No Content\r\n" +
                          "Access-Control-Allow-Origin: *\r\n" +
                          "Access-Control-Allow-Methods: POST, OPTIONS\r\n" +
                          "Access-Control-Allow-Headers: Content-Type, Authorization\r\n" +
                          "Content-Length: 0\r\nConnection: close\r\n\r\n";
            byte[] hb = Encoding.ASCII.GetBytes(resp);
            stream.Write(hb, 0, hb.Length);
            return;
        }
        if (method != "POST")
        {
            WriteJson(stream, 405, "{\"error\":\"Method Not Allowed\"}");
            return;
        }
        if (string.IsNullOrEmpty(apiKey))
        {
            WriteJson(stream, 500, "{\"error\":\"Missing ZHIPU_API_KEY in local server script\"}");
            return;
        }

        try
        {
            int statusCode;
            string contentType;
            string responseText = HttpPost(
                "https://open.bigmodel.cn/api/paas/v4/chat/completions",
                bodyBytes,
                "Bearer " + apiKey,
                out statusCode,
                out contentType);
            byte[] upBytes = Encoding.UTF8.GetBytes(responseText);
            WriteResponse(stream, statusCode, "Upstream", "application/json; charset=utf-8", upBytes);
        }
        catch (Exception ex)
        {
            WriteJson(stream, 502, "{\"error\":" + JsonEscape(ex.Message) + "}");
        }
    }

    private void HandleProxy(NetworkStream stream, string query)
    {
        string target = "";
        string[] pairs = query.Split('&');
        foreach (string pair in pairs)
        {
            int eq = pair.IndexOf('=');
            if (eq > 0)
            {
                string k = Uri.UnescapeDataString(pair.Substring(0, eq).Replace("+", " "));
                string v = Uri.UnescapeDataString(pair.Substring(eq + 1).Replace("+", " "));
                if (k == "url") target = v;
            }
        }
        if (string.IsNullOrEmpty(target) ||
            !(target.StartsWith("http://") || target.StartsWith("https://")))
        {
            WriteJson(stream, 400, "{\"error\":\"missing or invalid url\"}");
            return;
        }
        try
        {
            int statusCode;
            string contentType;
            string text = HttpGet(target, out statusCode, out contentType);
            byte[] bytes = Encoding.UTF8.GetBytes(text);
            WriteResponse(stream, statusCode, "Upstream", contentType, bytes);
        }
        catch (Exception ex)
        {
            WriteJson(stream, 502, "{\"error\":" + JsonEscape(ex.Message) + "}");
        }
    }

    private string HttpPost(string url, byte[] body, string authHeader,
        out int statusCode, out string contentType)
    {
        contentType = "application/json; charset=utf-8";
        HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
        req.Method = "POST";
        req.ContentType = "application/json";
        req.Timeout = 40000;
        req.ReadWriteTimeout = 40000;
        req.Proxy = null;
        if (!string.IsNullOrEmpty(authHeader))
            req.Headers["Authorization"] = authHeader;
        req.ContentLength = body.Length;
        using (Stream s = req.GetRequestStream())
        {
            if (body.Length > 0) s.Write(body, 0, body.Length);
        }
        return ReadWebResponse(req, out statusCode, out contentType);
    }

    private string HttpGet(string url, out int statusCode, out string contentType)
    {
        HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
        req.Method = "GET";
        req.Timeout = 40000;
        req.ReadWriteTimeout = 40000;
        req.Proxy = null;
        req.UserAgent = "ChemGameLocal/1.0";
        return ReadWebResponse(req, out statusCode, out contentType);
    }

    private string ReadWebResponse(HttpWebRequest req, out int statusCode, out string contentType)
    {
        contentType = "application/json; charset=utf-8";
        statusCode = 502;
        HttpWebResponse resp = null;
        try
        {
            resp = (HttpWebResponse)req.GetResponse();
        }
        catch (WebException wex)
        {
            if (wex.Response != null)
            {
                resp = (HttpWebResponse)wex.Response;
            }
            else
            {
                statusCode = 502;
                return "{\"error\":" + JsonEscape(wex.Message) + "}";
            }
        }
        using (resp)
        {
            if (resp == null) return "{\"error\":\"no response\"}";
            statusCode = (int)resp.StatusCode;
            string ct = resp.ContentType;
            if (!string.IsNullOrEmpty(ct)) contentType = ct;
            using (Stream rs = resp.GetResponseStream())
            using (MemoryStream ms = new MemoryStream())
            {
                if (rs != null)
                {
                    byte[] buffer = new byte[8192];
                    int n;
                    while ((n = rs.Read(buffer, 0, buffer.Length)) > 0)
                    {
                        ms.Write(buffer, 0, n);
                    }
                }
                return Encoding.UTF8.GetString(ms.ToArray());
            }
        }
    }

    private string JsonEscape(string s)
    {
        if (s == null) return "\"\"";
        s = s.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", "\\r").Replace("\n", "\\n");
        return "\"" + s + "\"";
    }

    private void WriteJson(NetworkStream stream, int status, string json)
    {
        WriteResponse(stream, status, "JSON", "application/json; charset=utf-8",
            Encoding.UTF8.GetBytes(json));
    }

    private void WriteResponse(NetworkStream stream, int status, string reason, string mime, byte[] body)
    {
        string head = "HTTP/1.1 " + status + " " + reason + "\r\n" +
                      "Content-Type: " + mime + "\r\n" +
                      "Content-Length: " + body.Length + "\r\n" +
                      "Access-Control-Allow-Origin: *\r\n" +
                      "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n" +
                      "Access-Control-Allow-Headers: Content-Type, Authorization\r\n" +
                      "Cache-Control: no-store\r\n" +
                      "Connection: close\r\n\r\n";
        byte[] hb = Encoding.ASCII.GetBytes(head);
        try
        {
            stream.Write(hb, 0, hb.Length);
            if (body.Length > 0) stream.Write(body, 0, body.Length);
            stream.Flush();
        }
        catch { }
    }
}
'@

if (-not ("ChemLocalServer" -as [type])) {
    try {
        if ($PSVersionTable.PSVersion.Major -ge 6) {
            # PowerShell 6+（Roslyn）需要抑制 SYSLIB0014
            Add-Type -TypeDefinition $csharp -Language CSharp -CompilerOptions "/nowarn:SYSLIB0014"
        } else {
            # Windows PowerShell 5.1 及更早版本：无 CompilerOptions 参数，源码内 #pragma warning disable 618 已生效
            Add-Type -TypeDefinition $csharp -Language CSharp
        }
    } catch {
        Write-Host "C# 本地服务器编译失败：$($_.Exception.Message)" -ForegroundColor Red
        Read-Host "按回车退出"
        exit 1
    }
}

$server = New-Object -TypeName ChemLocalServer -ArgumentList @($scriptDir, $port, $apiKey)
$server.Start()

$url = "http://127.0.0.1:$port/index.html"
Write-Host ""
Write-Host "本地服务器已启动：$url" -ForegroundColor Green
if ([string]::IsNullOrWhiteSpace($apiKey)) {
    Write-Host "未提供智谱 API Key：AI 请求会失败并自动回退本地化学引擎。" -ForegroundColor Yellow
} else {
    Write-Host "已加载智谱 API Key：/api/chat 将由本脚本转发到智谱。" -ForegroundColor Green
}
Write-Host "外部数据代理地址可填：http://127.0.0.1:$port/api/proxy" -ForegroundColor Cyan
Write-Host "保持此窗口开启；按 Ctrl+C 或关闭窗口停止服务。" -ForegroundColor Yellow

$profileDir = Join-Path $tempDir "chemgame_edge_local"
if (-not (Test-Path $profileDir)) {
    New-Item -ItemType Directory -Path $profileDir | Out-Null
}

$edge = @(
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
    "${env:ProgramFiles}\Microsoft\Edge\Application\msedge.exe"
) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1

if ($edge) {
    $edgeArgs = @(
        ('--user-data-dir="' + $profileDir + '"'),
        $url
    )
    Start-Process -FilePath $edge -ArgumentList $edgeArgs
} else {
    Start-Process $url
}

try {
    while ($true) {
        Start-Sleep -Seconds 3600
    }
} finally {
    $server.Stop()
}
