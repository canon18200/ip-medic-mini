# data/ — 运行时数据目录（不纳入版本库）

本目录由 `server.py` 首次启动时**自动创建**，存放的是**真实运行时数据**，因此已从
Git 仓库与 GitHub 公开页面中排除（见根目录 `.gitignore`）：

| 文件 / 目录 | 说明 | 为什么不能公开 |
|---|---|---|
| `ipmedic.db`(+`-wal`/`-shm`) | SQLite：用户、档案 JSON、上传记录、登录审计、会话 | 含真实用户数据 |
| `uploads/` | 用户上传的作品 / 相册 / 奖状 | 含真实个人材料 |
| `secret.key` | 会话签名密钥（32 字节随机） | 泄露即可伪造登录态 |
| `admin_hint.txt` | 首次启动生成的管理员密码 | 等于把后台密码公开 |

## 本地怎么跑起来

```bash
# 在本目录的上一级执行；首次运行会自动生成 data/ 与随机管理员密码
python server.py
# 或指定别的数据目录
python server.py --port 8080 --data-dir D:\ipmedic-data
```

管理员密码优先取环境变量 `IPM_ADMIN_PASS`；未设置时随机生成并打印在控制台，
同时写入 `data/admin_hint.txt`（登录一次后可删除该文件）。

## 只想要纯静态版（GitHub Pages / Netlify）

不需要本目录：前端在检测不到 `/api/health` 时自动进入**本地模式**，
数据存在浏览器 localStorage / IndexedDB 中。
