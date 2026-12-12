# tools/bin/ — 第三方二进制（不纳入版本库）

这里原本放的是两条**公网分享**通道的可执行文件，体积大（`cloudflared.exe` ≈ 53 MB），
不适合提交进 Git 仓库，因此已从版本库排除。需要时按下面的命令自己下载即可：

## 1. cloudflared（Cloudflare 隧道，`tools/share_public.ps1` 使用）

```powershell
# Windows x64
curl.exe -L -o tools\bin\cloudflared.exe `
  https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe
```

生成一个临时公网地址（无需账号）：

```powershell
tools\bin\cloudflared.exe tunnel --url http://127.0.0.1:8000
```

## 2. bore（bore.pub 端口转发，`tools/share_public.ps1` 备选）

```powershell
curl.exe -L -o tools\bin\bore.exe `
  https://github.com/ekzhang/bore/releases/latest/download/bore-x86_64-pc-windows-msvc.exe
```

## 只想局域网分享？

不需要这两个文件，直接用 `tools/share.ps1`（本机 IP + 防火墙放行）。
