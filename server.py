#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
IP-MEDIC · 后端服务（标准库实现 · 零依赖）
  - 静态站点（index.html / js / css）＋ 短链入口 /go
  - 本地 SQLite 数据库：data/ipmedic.db（用户 / 上传文件 / 档案 JSON / 会话）
  - 学生端 API：扫码打开网页 → 登录（姓名+学号+学院）→ 上传文件 / 同步档案
  - 管理后台：/admin（管理员密码登录）→ 用户、上传、统计、下载、删除、导出

启动：
  python IP-MEDIC/server.py                 # 默认 0.0.0.0:8000，数据在 IP-MEDIC/data/
  python IP-MEDIC/server.py --port 8080 --data-dir D:\\ipmedic-data
管理员密码：环境变量 IPM_ADMIN_PASS，未设置时用首次生成的随机密码（打印在控制台 + data/admin_hint.txt）
"""
import argparse
import base64
import hashlib
import hmac
import json
import mimetypes
import os
import re
import secrets
import shutil
import sqlite3
import sys
import time
import traceback
import urllib.parse
import urllib.request
import urllib.error
import uuid

from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass

HERE = os.path.dirname(os.path.abspath(__file__))
APP_ROOT = HERE
ENTRY_VERSION = '20261211b'
MAX_UPLOAD = 200 * 1024 * 1024          # 单文件上限 200MB
SESSION_DAYS = 30

MIME = {
    '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
    '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon',
    '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
    '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
    '.pdf': 'application/pdf', '.zip': 'application/zip',
    '.doc': 'application/msword',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xls': 'application/vnd.ms-excel',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.ppt': 'application/vnd.ms-powerpoint',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.mp3': 'audio/mpeg',
}


# --------------------------------------------------------------------------- DB
SCHEMA = """
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  college TEXT DEFAULT '',
  major TEXT DEFAULT '',
  role TEXT DEFAULT '学生',
  created_at TEXT NOT NULL,
  last_login TEXT
);
CREATE TABLE IF NOT EXISTS sessions(
  token TEXT PRIMARY KEY,
  uid INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS uploads(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid INTEGER NOT NULL,
  kind TEXT DEFAULT 'file',
  name TEXT NOT NULL,
  mime TEXT DEFAULT '',
  size INTEGER DEFAULT 0,
  sha256 TEXT DEFAULT '',
  path TEXT NOT NULL,
  note TEXT DEFAULT '',
  evidence_id TEXT DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS profiles(
  uid INTEGER PRIMARY KEY,
  json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS logins(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid INTEGER,
  code TEXT,
  action TEXT,
  ip TEXT,
  ua TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_uploads_uid ON uploads(uid);
CREATE INDEX IF NOT EXISTS idx_uploads_time ON uploads(created_at);
CREATE INDEX IF NOT EXISTS idx_sessions_uid ON sessions(uid);
"""


def now():
    return time.strftime('%Y-%m-%d %H:%M:%S')


def today():
    return time.strftime('%Y-%m-%d')


class DB:
    def __init__(self, path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        self.conn = sqlite3.connect(path, check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute('PRAGMA journal_mode=WAL')
        self.conn.executescript(SCHEMA)
        self.conn.commit()
        self.lock_ok = True
    # ---- 后台查询辅助（2026-11-26 管理界面升级） ---------------------------
    def count(self, sql, args=()):
        r = self.conn.execute(sql, args).fetchone()
        return int(r[0]) if r else 0

    def users_count(self, q=''):
        where, args = self._user_where(q)
        return self.count('SELECT COUNT(*) FROM users u WHERE 1=1' + where, args)

    def _user_where(self, q):
        if not q:
            return '', []
        like = '%' + q + '%'
        return ' AND (u.name LIKE ? OR u.code LIKE ? OR u.college LIKE ?)', [like, like, like]

    def users_page(self, q='', page=1, per=20):
        where, args = self._user_where(q)
        args = args + [per, (page - 1) * per]
        return self.q('SELECT u.*, (SELECT COUNT(*) FROM uploads x WHERE x.uid=u.id) AS ups, '
                      '(SELECT COALESCE(SUM(size),0) FROM uploads x WHERE x.uid=u.id) AS bytes '
                      'FROM users u WHERE 1=1' + where + ' ORDER BY u.id DESC LIMIT ? OFFSET ?', args)

    def uploads_count(self, q='', kind='', uid=None):
        where, args = self._up_where(q, kind, uid)
        return self.count('SELECT COUNT(*) FROM uploads x LEFT JOIN users us ON us.id=x.uid WHERE 1=1' + where, args)

    def _up_where(self, q='', kind='', uid=None):
        sql, args = '', []
        if q:
            like = '%' + q + '%'
            sql += ' AND (x.name LIKE ? OR x.note LIKE ? OR us.name LIKE ? OR us.code LIKE ?)'
            args += [like, like, like, like]
        if kind:
            sql += ' AND x.kind=?'
            args.append(kind)
        if uid:
            sql += ' AND x.uid=?'
            args.append(uid)
        return sql, args

    def uploads_page(self, q='', kind='', uid=None, page=1, per=20):
        where, args = self._up_where(q, kind, uid)
        args = args + [per, (page - 1) * per]
        return self.q('SELECT x.*, us.name AS user_name, us.code AS user_code '
                      'FROM uploads x LEFT JOIN users us ON us.id=x.uid WHERE 1=1' + where +
                      ' ORDER BY x.id DESC LIMIT ? OFFSET ?', args)

    def logins_page(self, page=1, per=30):
        return self.q('SELECT l.*, u.name AS user_name FROM logins l LEFT JOIN users u ON u.id=l.uid '
                      'ORDER BY l.id DESC LIMIT ? OFFSET ?', [per, (page - 1) * per])

    def logins_count(self):
        return self.count('SELECT COUNT(*) FROM logins')

    def trend_uploads(self, days=14):
        rows = self.q("SELECT substr(created_at,1,10) d, COUNT(*) c FROM uploads "
                      "WHERE created_at >= date('now','localtime','-%d day') GROUP BY d" % (days - 1))
        return {r['d']: r['c'] for r in rows}

    def trend_logins(self, days=14):
        rows = self.q("SELECT substr(created_at,1,10) d, COUNT(*) c FROM logins "
                      "WHERE action='login' AND created_at >= date('now','localtime','-%d day') GROUP BY d" % (days - 1))
        return {r['d']: r['c'] for r in rows}

    def kind_stats(self):
        return self.q('SELECT kind, COUNT(*) c, COALESCE(SUM(size),0) b FROM uploads GROUP BY kind ORDER BY c DESC')

    def top_users(self, limit=6):
        return self.q('SELECT u.id,u.name,u.code,COUNT(x.id) c,COALESCE(SUM(x.size),0) b '
                      'FROM users u LEFT JOIN uploads x ON x.uid=u.id GROUP BY u.id '
                      'ORDER BY c DESC, b DESC LIMIT ?', [limit])

    def size_stats(self):
        return {
            'uploads': self.count('SELECT COALESCE(SUM(size),0) FROM uploads'),
            'users': self.count('SELECT COUNT(*) FROM users'),
            'profiles': self.count('SELECT COUNT(*) FROM profiles'),
            'logins': self.count('SELECT COUNT(*) FROM logins'),
        }

    def uploads_by_user(self, uid):
        return self.q('SELECT * FROM uploads WHERE uid=? ORDER BY id DESC LIMIT 200', (uid,))

    def delete_upload(self, upid):
        up = self.upload(upid)
        if not up:
            return False
        try:
            os.remove(up['path'])
        except Exception:
            pass
        self.x('DELETE FROM uploads WHERE id=?', (upid,))
        return True

    def delete_user(self, uid):
        for up in self.uploads_by_user(uid):
            try:
                os.remove(up['path'])
            except Exception:
                pass
        self.x('DELETE FROM uploads WHERE uid=?', (uid,))
        self.x('DELETE FROM profiles WHERE uid=?', (uid,))
        self.x('DELETE FROM sessions WHERE uid=?', (uid,))
        self.x('DELETE FROM users WHERE id=?', (uid,))
        return True

    def profile_filled(self, uid):
        p = self.profile(uid)
        if not p:
            return 0
        prof = p.get('profile') if isinstance(p, dict) and 'profile' in p else p
        if not isinstance(prof, dict):
            return 0
        keys = ['name', 'q1', 'q2', 'q3', 'q4', 'q5', 'workName', 'sentence']
        filled = sum(1 for k in keys if str(prof.get(k) or '').strip())
        return int(round(filled / len(keys) * 100))

    def q(self, sql, args=()):
        return [dict(r) for r in self.conn.execute(sql, args).fetchall()]

    def one(self, sql, args=()):
        r = self.conn.execute(sql, args).fetchone()
        return dict(r) if r else None

    def x(self, sql, args=()):
        cur = self.conn.execute(sql, args)
        self.conn.commit()
        return cur.lastrowid

    # users ------------------------------------------------------------------
    def user_by_code(self, code):
        return self.one('SELECT * FROM users WHERE code=?', (code,))

    def user(self, uid):
        return self.one('SELECT * FROM users WHERE id=?', (uid,))

    def upsert_user(self, code, name, college, major=''):
        u = self.user_by_code(code)
        if u:
            self.x('UPDATE users SET name=?, college=?, major=?, last_login=? WHERE id=?',
                   (name, college, major, now(), u['id']))
            return self.user(u['id'])
        uid = self.x('INSERT INTO users(code,name,college,major,created_at,last_login) VALUES(?,?,?,?,?,?)',
                     (code, name, college, major, now(), now()))
        return self.user(uid)

    # sessions ---------------------------------------------------------------
    def new_session(self, uid):
        tok = secrets.token_urlsafe(32)
        exp = time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(time.time() + SESSION_DAYS * 86400))
        self.x('INSERT INTO sessions(token,uid,created_at,expires_at) VALUES(?,?,?,?)', (tok, uid, now(), exp))
        return tok, exp

    def session_user(self, tok):
        if not tok:
            return None
        s = self.one('SELECT * FROM sessions WHERE token=?', (tok,))
        if not s:
            return None
        if s['expires_at'] < now():
            self.x('DELETE FROM sessions WHERE token=?', (tok,))
            return None
        return self.user(s['uid'])

    # uploads ----------------------------------------------------------------
    def add_upload(self, uid, kind, name, mime, size, sha, path, note='', evidence_id=''):
        return self.x('INSERT INTO uploads(uid,kind,name,mime,size,sha256,path,note,evidence_id,created_at) '
                      'VALUES(?,?,?,?,?,?,?,?,?,?)',
                      (uid, kind, name, mime, size, sha, path, note, evidence_id, now()))

    def uploads(self, uid=None, q='', limit=200):
        sql = ('SELECT u.*, us.name AS user_name, us.code AS user_code FROM uploads u '
               'LEFT JOIN users us ON us.id=u.uid WHERE 1=1')
        args = []
        if uid:
            sql += ' AND u.uid=?'
            args.append(uid)
        if q:
            sql += ' AND (u.name LIKE ? OR u.note LIKE ? OR us.name LIKE ? OR us.code LIKE ?)'
            like = '%' + q + '%'
            args += [like, like, like, like]
        sql += ' ORDER BY u.id DESC LIMIT ?'
        args.append(limit)
        return self.q(sql, args)

    def upload(self, upid):
        return self.one('SELECT u.*, us.name AS user_name, us.code AS user_code FROM uploads u '
                        'LEFT JOIN users us ON us.id=u.uid WHERE u.id=?', (upid,))

    # profiles ---------------------------------------------------------------
    def profile(self, uid):
        r = self.one('SELECT * FROM profiles WHERE uid=?', (uid,))
        if not r:
            return None
        try:
            return json.loads(r['json'])
        except Exception:
            return None

    def save_profile(self, uid, data):
        js = json.dumps(data, ensure_ascii=False)
        if self.one('SELECT uid FROM profiles WHERE uid=?', (uid,)):
            self.x('UPDATE profiles SET json=?, updated_at=? WHERE uid=?', (js, now(), uid))
        else:
            self.x('INSERT INTO profiles(uid,json,updated_at) VALUES(?,?,?)', (uid, js, now()))

    # stats ------------------------------------------------------------------
    def stats(self):
        return {
            'users': (self.one('SELECT COUNT(*) c FROM users') or {}).get('c', 0),
            'uploads': (self.one('SELECT COUNT(*) c FROM uploads') or {}).get('c', 0),
            'bytes': (self.one('SELECT COALESCE(SUM(size),0) c FROM uploads') or {}).get('c', 0),
            'today_users': (self.one('SELECT COUNT(*) c FROM users WHERE last_login LIKE ?', (today() + '%',)) or {}).get('c', 0),
            'today_uploads': (self.one('SELECT COUNT(*) c FROM uploads WHERE created_at LIKE ?', (today() + '%',)) or {}).get('c', 0),
            'today_logins': (self.one("SELECT COUNT(*) c FROM logins WHERE action='login' AND created_at LIKE ?", (today() + '%',)) or {}).get('c', 0),
        }

    def log(self, uid, code, action, ip, ua):
        self.x('INSERT INTO logins(uid,code,action,ip,ua,created_at) VALUES(?,?,?,?,?,?)',
               (uid, code, action, ip, (ua or '')[:200], now()))


# ------------------------------------------------------------------ 多部分表单
def parse_multipart(body, boundary):
    """返回 (fields:dict[str,str], files:list[dict])；够用即可，不追求完整 RFC。"""
    fields, files = {}, []
    sep = b'--' + boundary
    parts = body.split(sep)
    for part in parts[1:]:
        if part.startswith(b'--'):
            break
        part = part.lstrip(b'\r\n')
        if b'\r\n\r\n' not in part:
            continue
        head, data = part.split(b'\r\n\r\n', 1)
        if data.endswith(b'\r\n'):
            data = data[:-2]
        head_txt = head.decode('utf-8', 'replace')
        name = None
        filename = None
        m = re.search(r'name="([^"]*)"', head_txt)
        if m:
            name = m.group(1)
        m = re.search(r'filename="([^"]*)"', head_txt)
        if m:
            filename = m.group(1)
        m = re.search(r'Content-Type:\s*([^\r\n;]+)', head_txt, re.I)
        ctype = m.group(1).strip() if m else ''
        if filename:
            files.append({'field': name, 'filename': filename, 'ctype': ctype or 'application/octet-stream', 'data': data})
        else:
            fields[name or ''] = data.decode('utf-8', 'replace')
    return fields, files


def safe_name(name):
    name = str(name or 'file')
    name = os.path.basename(name.replace('\\', '/'))
    name = re.sub(r'[^\w.\-\u4e00-\u9fff ]+', '_', name).strip() or 'file'
    return name[:120]


# ------------------------------------------------------------------- 管理界面
# 设计：左侧导航 + 主区（总览 / 学生 / 上传 / 登录审计 / 设置 / 学生详情）
CSS = """
:root{--bg:#0d1117;--card:#151b23;--card2:#1c232c;--line:#30363d;--line2:#21262d;
--text:#e6edf3;--text2:#c9d1d9;--muted:#8b949e;--accent:#2f81f7;--green:#3fb950;
--red:#f85149;--amber:#d29922;--purple:#a371f7;--r:8px}
*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;background:var(--bg);color:var(--text);font:14px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;-webkit-font-smoothing:antialiased}
a{color:var(--accent);text-decoration:none}
a:hover{text-decoration:underline}
.mono{font-family:ui-monospace,Consolas,'Courier New',monospace;font-size:12px}
.muted{color:var(--muted)}
.right{text-align:right}
.nowrap{white-space:nowrap}
.shell{display:grid;grid-template-columns:212px minmax(0,1fr);min-height:100vh}
.side{background:var(--card);border-right:1px solid var(--line);padding:16px 12px;display:flex;flex-direction:column;position:sticky;top:0;height:100vh}
.side .brand{font-weight:750;letter-spacing:.06em;padding:4px 10px 14px;font-size:15px}
.side .brand span{display:block;color:var(--muted);font-weight:400;font-size:10px;letter-spacing:.18em;margin-top:2px}
.side nav{display:grid;gap:2px}
.side nav a{display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:6px;color:var(--text2);font-size:13px;text-decoration:none}
.side nav a:hover{background:var(--card2);color:var(--text)}
.side nav a.on{background:rgba(56,139,253,.15);color:#79c0ff;font-weight:600}
.side .side-foot{margin-top:auto;display:grid;gap:6px;padding-top:12px;border-top:1px solid var(--line2)}
.side .side-foot a{font-size:12.5px;color:var(--muted);padding:6px 10px}
.side .side-foot a:hover{color:var(--text)}
.main{min-width:0;display:flex;flex-direction:column}
.topbar{display:flex;align-items:center;gap:12px;padding:14px 22px;border-bottom:1px solid var(--line);background:var(--card);position:sticky;top:0;z-index:5}
.topbar h1{font-size:16px;margin:0;font-weight:650}
.topbar .sub{font-size:12px;color:var(--muted)}
.topbar .grow{flex:1}
.chip{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line);border-radius:999px;padding:2px 10px;font-size:12px;color:var(--text2);background:var(--card2)}
.wrap{padding:20px 22px 40px;max-width:1280px;width:100%}
.kpis{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px;margin-bottom:16px}
.kpi{border:1px solid var(--line);border-radius:var(--r);background:var(--card);padding:12px 14px}
.kpi b{display:block;font-size:23px;font-weight:750;letter-spacing:-.02em}
.kpi span{font-size:11.5px;color:var(--muted)}
.kpi.a b{color:#79c0ff}.kpi.g b{color:#56d364}.kpi.w b{color:#e3b341}.kpi.r b{color:#ff9492}
.card{border:1px solid var(--line);border-radius:var(--r);background:var(--card);margin-bottom:16px;overflow:hidden}
.card-hd{display:flex;align-items:center;gap:10px;padding:10px 14px;border-bottom:1px solid var(--line);font-weight:600;font-size:13px}
.card-hd .grow{flex:1}
.card-hd .hint{font-weight:400;font-size:11.5px;color:var(--muted)}
.card-bd{padding:14px}
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{padding:9px 12px;text-align:left;border-bottom:1px solid var(--line2);vertical-align:middle}
th{color:var(--muted);font-weight:600;font-size:11.5px;letter-spacing:.03em;background:#0f151c;position:sticky;top:0}
tr:hover td{background:#111821}
td.wrap{white-space:normal}
.empty{padding:32px;text-align:center;color:var(--muted);font-size:13px}
.right{text-align:right}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:30px;padding:0 12px;border:1px solid rgba(240,246,252,.12);border-radius:6px;background:#21262d;color:var(--text);font-size:13px;font-weight:600;cursor:pointer;text-decoration:none}
.btn:hover{background:#30363d;text-decoration:none}
.btn.primary{background:#238636;color:#fff;border-color:transparent}
.btn.primary:hover{background:#2ea043}
.btn.red{color:#ff9492}
.btn.red:hover{background:#f85149;color:#fff;border-color:transparent}
.btn.sm{height:26px;padding:0 9px;font-size:12px}
input[type=text],input[type=password],input[type=search],input[type=date],select{height:32px;border:1px solid var(--line);border-radius:6px;background:#0d1117;color:var(--text);padding:0 10px;font-size:13px}
input:focus,select:focus{outline:none;border-color:var(--accent);box-shadow:0 0 0 3px rgba(88,166,255,.25)}
form.inline{display:inline-flex;gap:8px;align-items:center;margin:0}
.filters{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:10px 14px;border-bottom:1px solid var(--line)}
.pager{display:flex;align-items:center;gap:10px;padding:10px 14px;border-top:1px solid var(--line);font-size:12.5px;color:var(--muted)}
.pager .grow{flex:1}
.login{max-width:400px;margin:12vh auto;border:1px solid var(--line);border-radius:14px;background:var(--card);padding:26px}
.login h1{font-size:20px;margin:0 0 4px}
.login p{color:var(--muted);font-size:12.5px;margin:0 0 18px}
.login .row{display:grid;gap:10px}
.alert{border:1px solid var(--line);background:var(--card2);border-radius:6px;padding:10px 12px;font-size:12.5px;margin-bottom:12px}
.alert.err{border-color:rgba(248,81,73,.4);background:rgba(248,81,73,.12);color:#ff9492}
.alert.ok{border-color:rgba(63,185,80,.4);background:rgba(63,185,80,.12);color:#56d364}
.thumb{width:38px;height:38px;object-fit:cover;border-radius:5px;border:1px solid var(--line);background:#0d1117;display:block}
.fileicon{width:38px;height:38px;border-radius:5px;border:1px solid var(--line);display:grid;place-items:center;font-size:10px;color:var(--muted);background:#0d1117}
.grid2{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px}
.kv{display:grid;grid-template-columns:112px minmax(0,1fr);gap:10px;padding:7px 0;border-bottom:1px dashed var(--line2);font-size:13px}
.kv:last-child{border-bottom:0}
.kv .k{color:var(--muted);font-size:12px}
.sec-title{font-size:12px;font-weight:600;color:var(--muted);letter-spacing:.08em;margin:18px 0 8px}
.bars{display:grid;gap:8px}
.bar{display:grid;grid-template-columns:120px minmax(0,1fr) 56px;gap:10px;align-items:center;font-size:12px;color:var(--text2)}
.bar .track{height:8px;border-radius:999px;background:var(--line2);overflow:hidden}
.bar .track i{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,#2f81f7,#3fb950)}
.trend{display:flex;align-items:flex-end;gap:6px;height:120px;padding:8px 0 0}
.trend .col{flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:4px;min-width:0}
.trend .col i{display:block;width:100%;max-width:26px;border-radius:3px 3px 0 0;background:#2f81f7;opacity:.85}
.trend .col span{font-size:9.5px;color:var(--muted);white-space:nowrap}
.trend .col b{font-size:10px;color:var(--text2);font-weight:600}
.tagk{display:inline-block;padding:1px 8px;border-radius:999px;font-size:11px;border:1px solid var(--line);color:var(--text2);background:var(--card2)}
.tagk.img{border-color:transparent;background:rgba(163,113,247,.16);color:#d2a8ff}
.tagk.doc{border-color:transparent;background:rgba(56,139,253,.16);color:#79c0ff}
.tagk.other{border-color:transparent;background:rgba(139,148,158,.16);color:#adbac7}
.danger{border:1px solid rgba(248,81,73,.35);border-radius:var(--r);padding:14px;background:rgba(248,81,73,.06)}
.small{font-size:12px}
@media (max-width:940px){.shell{grid-template-columns:1fr}.side{position:static;height:auto;flex-direction:row;align-items:center;gap:8px;overflow-x:auto}.side nav{display:flex}.side .side-foot{margin:0;border:0;display:flex}.kpis{grid-template-columns:repeat(3,minmax(0,1fr))}.grid2{grid-template-columns:1fr}.wrap{padding:14px}}
@media (max-width:600px){.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.topbar{padding:12px 14px}}
"""


def esc(s):
    return (str(s if s is not None else '')
            .replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')
            .replace('"', '&quot;'))


def human(n):
    try:
        n = float(n or 0)
    except Exception:
        return '0 B'
    for u in ('B', 'KB', 'MB', 'GB', 'TB'):
        if n < 1024:
            return ('%d %s' % (n, u)) if u == 'B' else ('%.1f %s' % (n, u))
        n /= 1024.0
    return '%.1f PB' % n


def kind_tag(kind):
    k = (kind or '').lower()
    if k in ('image', '图片'):
        return '<span class="tagk img">图片</span>'
    if k in ('material', 'file', '文件', 'doc'):
        return '<span class="tagk doc">%s</span>' % esc(kind or '文件')
    return '<span class="tagk other">%s</span>' % esc(kind or '其他')


def pager(total, page, per, base, extra=''):
    pages = max(1, (total + per - 1) // per)
    page = min(max(1, page), pages)
    prev = max(1, page - 1)
    nxt = min(pages, page + 1)
    sep = '&' if ('?' in base) else '?'

    def link(p):
        return '%s%s%s&p=%d' % (base, sep, extra, p) if extra else '%s%sp=%d' % (base, sep, p)

    return ('<div class="pager"><span>共 <b>%d</b> 条 · 第 %d/%d 页</span><span class="grow"></span>'
            '<a class="btn sm" href="%s">上一页</a><a class="btn sm" href="%s">下一页</a></div>'
            % (total, page, pages, link(prev), link(nxt)))


def layout(title, body, active='overview', sub='', msg='', err=''):
    nav = [('overview', '总览', '/admin?view=overview'),
           ('users', '学生', '/admin?view=users'),
           ('uploads', '上传文件', '/admin?view=uploads'),
           ('logins', '登录审计', '/admin?view=logins'),
           ('settings', '设置', '/admin?view=settings')]
    links = ''.join('<a href="%s"%s>%s</a>' % (u, ' class="on"' if k == active else '', t) for k, t, u in nav)
    al = ''
    if msg:
        al = '<div class="alert ok">%s</div>' % esc(msg)
    if err:
        al += '<div class="alert err">%s</div>' % esc(err)
    return """<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>%s · IP-MEDIC 管理后台</title><style>%s</style></head><body>
<div class="shell">
  <aside class="side">
    <div class="brand">IP·MEDIC<span>ADMIN CONSOLE</span></div>
    <nav>%s</nav>
    <div class="side-foot">
      <a href="/go" target="_blank">↗ 打开前端</a>
      <a href="/admin/logout">退出登录</a>
    </div>
  </aside>
  <main class="main">
    <header class="topbar"><h1>%s</h1><span class="sub">%s</span><span class="grow"></span>
      <span class="chip">管理员</span></header>
    <div class="wrap">%s%s</div>
  </main>
</div></body></html>""" % (esc(title), CSS, links, esc(title), esc(sub), al, body)


# ---------------------------------------------------------------------- Handler
class Handler(BaseHTTPRequestHandler):
    server_version = 'IP-MEDIC/3.0'
    protocol_version = 'HTTP/1.1'

    # ---- helpers ---------------------------------------------------------
    @property
    def app(self):
        return self.server.app

    def cookie(self, name):
        raw = self.headers.get('Cookie') or ''
        try:
            c = SimpleCookie()
            c.load(raw)
            return c[name].value if name in c else None
        except Exception:
            return None

    def cookies(self):
        raw = self.headers.get('Cookie') or ''
        out = {}
        try:
            c = SimpleCookie()
            c.load(raw)
            for k, m in c.items():
                out[k] = m.value
        except Exception:
            pass
        return out

    def send_json(self, obj, status=200, headers=None):
        data = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    def send_html(self, html, status=200, headers=None):
        data = html.encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    def redirect(self, to, headers=None):
        self.send_response(302)
        self.send_header('Location', to)
        self.send_header('Content-Length', '0')
        self.send_header('Cache-Control', 'no-store')
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()

    def body_json(self):
        n = int(self.headers.get('Content-Length') or 0)
        if n <= 0 or n > 4 * 1024 * 1024:
            return {}
        try:
            return json.loads(self.rfile.read(n).decode('utf-8'))
        except Exception:
            return {}

    def client_ip(self):
        xff = self.headers.get('X-Forwarded-For') or ''
        return (xff.split(',')[0].strip() if xff else (self.client_address[0] if self.client_address else ''))

    def current_user(self):
        return self.app.db.session_user(self.cookies().get('ipm_sid'))

    def is_admin(self):
        return self.app.check_admin(self.cookies().get('ipm_admin'))

    # ---- routing ---------------------------------------------------------
    def do_GET(self):
        try:
            u = urllib.parse.urlparse(self.path)
            path = u.path
            qs = urllib.parse.parse_qs(u.query or '')
            if path == '/api/health':
                return self.send_json({'ok': True, 'service': 'ip-medic', 'version': '3.0', 'time': now()})
            if path == '/api/me':
                usr = self.current_user()
                if not usr:
                    return self.send_json({'ok': False, 'error': '未登录'}, 401)
                return self.send_json({'ok': True, 'user': usr, 'uploads': len(self.app.db.uploads(usr['id']))})
            if path == '/api/profile':
                usr = self.current_user()
                if not usr:
                    return self.send_json({'ok': False, 'error': '未登录'}, 401)
                return self.send_json({'ok': True, 'profile': self.app.db.profile(usr['id'])})
            if path.startswith('/files/'):
                return self.serve_file(path)
            if path == '/admin' or path.startswith('/admin/'):
                return self.admin_route(path, qs)
            if path in ('/', '/go', '/index', '/login', '/upload'):
                return self.redirect('/index.html?v=' + ENTRY_VERSION)
            return self.serve_static(path)
        except Exception:
            traceback.print_exc()
            return self.send_json({'ok': False, 'error': 'server error'}, 500)

    def do_POST(self):
        try:
            u = urllib.parse.urlparse(self.path)
            path = u.path
            if path == '/api/ai/judge':
                return self.api_ai_judge()
            if path == '/api/ai/plan':
                return self.api_ai_plan()
            if path == '/api/login':
                return self.api_login()
            if path == '/api/logout':
                return self.send_json({'ok': True}, 200, {'Set-Cookie': 'ipm_sid=; Path=/; Max-Age=0; SameSite=Lax'})
            if path == '/api/upload':
                return self.api_upload()
            if path in ('/admin/login', '/admin'):
                return self.admin_login()
            if path.startswith('/admin/'):
                return self.admin_post(path)

            return self.send_json({'ok': False, 'error': 'not found'}, 404)
        except Exception:
            traceback.print_exc()
            return self.send_json({'ok': False, 'error': 'server error'}, 500)

    def do_PUT(self):
        try:
            u = urllib.parse.urlparse(self.path)
            if u.path == '/api/profile':
                usr = self.current_user()
                if not usr:
                    return self.send_json({'ok': False, 'error': '未登录'}, 401)
                data = self.body_json()
                prof = data.get('profile')
                if not isinstance(prof, dict):
                    return self.send_json({'ok': False, 'error': 'profile 必须是对象'}, 400)
                self.app.db.save_profile(usr['id'], {'profile': prof,
                                                    'sixdim': data.get('sixdim') or {},
                                                    'meta': data.get('meta') or {}})
                return self.send_json({'ok': True, 'at': now()})
            return self.send_json({'ok': False, 'error': 'not found'}, 404)
        except Exception:
            traceback.print_exc()
            return self.send_json({'ok': False, 'error': 'server error'}, 500)

    def do_DELETE(self):
        try:
            u = urllib.parse.urlparse(self.path)
            m = re.match(r'^/api/admin/uploads/(\d+)$', u.path)
            if m:
                if not self.is_admin():
                    return self.send_json({'ok': False, 'error': '需要管理员'}, 403)
                up = self.app.db.upload(int(m.group(1)))
                if up:
                    try:
                        os.remove(up['path'])
                    except Exception:
                        pass
                    self.app.db.x('DELETE FROM uploads WHERE id=?', (up['id'],))
                return self.send_json({'ok': True})
            return self.send_json({'ok': False, 'error': 'not found'}, 404)
        except Exception:
            traceback.print_exc()
            return self.send_json({'ok': False, 'error': 'server error'}, 500)

    # ---- API 实现 --------------------------------------------------------

    # ---------------- DeepSeek 判定代理（key 只留在服务器） ----------------
    # 学校 OpenAI 兼容网关（2026-12-04 切换）；可用环境变量覆盖
    AI_BASE = os.environ.get('AI_BASE_URL', 'https://mcai.mycc.edu.cn/v1').rstrip('/')
    AI_KEY = os.environ.get('AI_API_KEY', os.environ.get('DEEPSEEK_API_KEY',
        'sk_NO7c8Rg1Vqz7B-8s114Bos2FBUIWJPXZbsfOWwRVkAuvp3Ud'))
    AI_MODELS = [m.strip() for m in os.environ.get(
        'AI_MODEL', 'deepseek-v4.1-flash,deepseek-v4-flash-0731').split(',') if m.strip()]
    AI_URL = AI_BASE + '/chat/completions'
    # 兼容旧代码引用
    DEEPSEEK_KEY = AI_KEY
    DEEPSEEK_MODELS = AI_MODELS
    DEEPSEEK_URL = AI_URL
    # 临时回退（学校 Key 生效前保证 AI 可用；可用环境变量关闭：AI_FALLBACK_KEY=''）
    AI_FALLBACK_BASE = os.environ.get('AI_FALLBACK_BASE', 'https://api.deepseek.com/v1').rstrip('/')
    AI_FALLBACK_KEY = os.environ.get('AI_FALLBACK_KEY', '')
    AI_FALLBACK_MODELS = [m.strip() for m in os.environ.get(
        'AI_FALLBACK_MODEL', 'deepseek-flash,deepseek-chat').split(',') if m.strip()]


    PLAN_SYS = ('你是严格的个人 IP 教练。根据用户的方向、六维得分与「他自己想做具体的事」，给出一份未来几个月 + 未来几年的 IP 打造路线。'
                '只输出 JSON 对象：{"title":"规划标题","summary":"一段80字内总述","months":[{"period":"第1个月",'
                '"goal":"本月目标","tasks":["可执行任务，3条，能留下证据"]}],"years":[{"period":"第1年","goal":"年度目标",'
                '"milestones":["3条里程碑"]}],"evidence":["5条证据清单"],"risks":["3条风险与对策"],"firstStep":"今天就能做的第一步"}。'
                '要求：months 固定4条（第1–4个月，覆盖未来一个学期）；years 固定3条（第1–3年）；任务必须具体、可在校内完成、'
                '能留下可核验证据；尊重用户想做的事，但要说清可行性；不代写人设与经历，不编数据。')


    def ai_targets(self):
        out = [('学校网关', self.AI_BASE, self.AI_KEY, self.AI_MODELS)]
        if self.AI_FALLBACK_KEY:
            out.append(('临时回退', self.AI_FALLBACK_BASE, self.AI_FALLBACK_KEY, self.AI_FALLBACK_MODELS))
        return out

    def ai_complete(self, payload, timeout=60):
        last = ''
        for tag, base, key, models in self.ai_targets():
            for model in models:
                try:
                    payload['model'] = model
                    req = urllib.request.Request(
                        base + '/chat/completions',
                        data=json.dumps(payload, ensure_ascii=False).encode('utf-8'),
                        headers={'Content-Type': 'application/json',
                                 'Authorization': 'Bearer ' + key})
                    with urllib.request.urlopen(req, timeout=timeout) as r:
                        data = json.loads(r.read().decode('utf-8', 'replace'))
                    content = data['choices'][0]['message']['content']
                    obj = json.loads(re.sub(r'^```json\s*|```$', '', content.strip()))
                    obj['source'] = 'DeepSeek（' + model + '，' + tag + '）'
                    return obj
                except urllib.error.HTTPError as e:
                    last = 'HTTP %s' % e.code
                    continue
                except Exception as e:
                    last = str(e)
                    continue
        raise RuntimeError(last or 'no model available')

    def api_ai_plan(self):
        try:
            body = self.body_json() or {}
        except Exception:
            body = {}
        text = str(body.get('text') or '')[:6000]
        if not text.strip():
            return self.send_json({'ok': False, 'error': 'empty text'}, 400)
        payload = {
            'temperature': 0.4,
            'response_format': {'type': 'json_object'},
            'messages': [{'role': 'system', 'content': self.PLAN_SYS}, {'role': 'user', 'content': text}]
        }
        try:
            obj = self.ai_complete(payload, timeout=120)
        except Exception as e:
            return self.send_json({'ok': False, 'error': 'plan unavailable', 'detail': str(e)}, 502)
        if not obj.get('months') and not obj.get('years'):
            return self.send_json({'ok': False, 'error': 'plan unavailable', 'detail': 'no months/years'}, 502)
        return self.send_json(obj, 200)

        return self.send_json({'ok': False, 'error': 'plan unavailable', 'detail': last_err}, 502)

    def api_ai_judge(self):
        try:
            body = self.body_json() or {}
        except Exception:
            body = {}
        text = str(body.get('text') or '')[:8000]
        kind = str(body.get('kind') or '')[:32]
        if not text.strip():
            return self.send_json({'ok': False, 'error': 'empty text'}, 400)
        sys_prompt = ('你是严格的个人 IP 教练。只判断两件事：1) 有没有方向：明确的对象、领域、目标或服务对象；'
                      '2) 有没有证据：可核验的事实、作品、数据、交易、截图或可打开的材料。'
                      '只输出 JSON 对象：{"direction":true/false,"evidence":true/false,"ok":true/false,'
                      '"reasons":["用中文指出缺什么，最多3条"],"advice":"一句可执行的补法"}。'
                      '若没有方向或没有证据，ok 必须为 false。不要评价人，不要编造。')
        payload = {
            'temperature': 0.2,
            'response_format': {'type': 'json_object'},
            'messages': [{'role': 'system', 'content': sys_prompt},
                         {'role': 'user', 'content': ('类型：' + kind + '\n' if kind else '') + text}]
        }
        try:
            return self.send_json(self.ai_complete(payload, timeout=60), 200)
        except Exception as e:
            return self.send_json({'ok': False, 'error': 'deepseek unavailable', 'detail': str(e)}, 502)

        return self.send_json({'ok': False, 'error': 'deepseek unavailable', 'detail': last_err}, 502)

    def api_login(self):
        d = self.body_json()
        name = str(d.get('name') or '').strip()
        code = str(d.get('code') or '').strip()
        college = str(d.get('college') or '').strip()
        major = str(d.get('major') or '').strip()
        if not name or len(name) > 30:
            return self.send_json({'ok': False, 'error': '请填写姓名（≤30 字）'}, 400)
        if not re.match(r'^[A-Za-z0-9_\-]{2,32}$', code):
            return self.send_json({'ok': False, 'error': '学号/工号只能是 2–32 位字母数字'}, 400)
        usr = self.app.db.upsert_user(code, name, college, major)
        tok, exp = self.app.db.new_session(usr['id'])
        self.app.db.log(usr['id'], code, 'login', self.client_ip(), self.headers.get('User-Agent'))
        return self.send_json({'ok': True, 'user': usr},
                              200, {'Set-Cookie': 'ipm_sid=%s; Path=/; HttpOnly; SameSite=Lax; Max-Age=%d'
                                                  % (tok, SESSION_DAYS * 86400)})

    def api_upload(self):
        usr = self.current_user()
        if not usr:
            return self.send_json({'ok': False, 'error': '未登录'}, 401)
        ctype = self.headers.get('Content-Type') or ''
        m = re.search(r'boundary=([^;]+)', ctype)
        if 'multipart/form-data' not in ctype or not m:
            return self.send_json({'ok': False, 'error': '需要 multipart/form-data'}, 400)
        n = int(self.headers.get('Content-Length') or 0)
        if n <= 0 or n > MAX_UPLOAD + 1024 * 1024:
            return self.send_json({'ok': False, 'error': '文件过大或为空（上限 %d MB）' % (MAX_UPLOAD // 1024 // 1024)}, 413)
        body = self.rfile.read(n)
        fields, files = parse_multipart(body, m.group(1).strip('"').encode())
        if not files:
            return self.send_json({'ok': False, 'error': '没有收到文件'}, 400)
        kind = fields.get('kind', 'file')
        note = fields.get('note', '')
        evidence = fields.get('evidence_id', '')
        day_dir = os.path.join(self.app.upload_dir, time.strftime('%Y'), time.strftime('%m'))
        os.makedirs(day_dir, exist_ok=True)
        out = []
        for f in files:
            data = f['data']
            if len(data) > MAX_UPLOAD:
                continue
            sha = hashlib.sha256(data).hexdigest()
            nm = safe_name(f['filename'] or f['field'])
            stored = os.path.join(day_dir, '%s_%s' % (uuid.uuid4().hex[:12], nm))
            with open(stored, 'wb') as fh:
                fh.write(data)
            upid = self.app.db.add_upload(usr['id'], kind, nm, f['ctype'], len(data), sha,
                                          stored, note, evidence)
            out.append({'id': upid, 'name': nm, 'size': len(data), 'sha256': sha,
                        'mime': f['ctype'], 'url': '/files/%d' % upid})
        if not out:
            return self.send_json({'ok': False, 'error': '没有可保存的文件'}, 400)
        return self.send_json({'ok': True, 'files': out, 'user': {'id': usr['id'], 'name': usr['name']}})

    # ---- 文件与静态 ------------------------------------------------------
    def serve_file(self, path):
        m = re.match(r'^/files/(\d+)$', path)
        if not m:
            return self.send_json({'ok': False, 'error': 'not found'}, 404)
        up = self.app.db.upload(int(m.group(1)))
        if not up:
            return self.send_json({'ok': False, 'error': '文件不存在'}, 404)
        usr = self.current_user()
        if not (self.is_admin() or (usr and usr['id'] == up['uid'])):
            return self.send_json({'ok': False, 'error': '无权访问'}, 403)
        if not os.path.exists(up['path']):
            return self.send_json({'ok': False, 'error': '文件已丢失'}, 404)
        size = os.path.getsize(up['path'])
        self.send_response(200)
        self.send_header('Content-Type', up['mime'] or 'application/octet-stream')
        self.send_header('Content-Length', str(size))
        self.send_header('Content-Disposition', 'inline; filename="%s"' % urllib.parse.quote(up['name']))
        self.send_header('Cache-Control', 'private, max-age=3600')
        self.end_headers()
        with open(up['path'], 'rb') as f:
            shutil.copyfileobj(f, self.wfile)

    def serve_static(self, path):
        rel = urllib.parse.unquote(path.lstrip('/')) or 'index.html'
        # 禁止通过静态路由访问数据库、密钥、后端源码与工具目录（文件只能走 /files/<id> 鉴权下载）
        blocked = ('admin', 'data/', 'server.py', 'tools/', 'tests/', 'docs/')
        if rel.startswith(blocked) or rel.endswith(('.db', '.db-wal', '.db-shm', '.key')):
            return self.send_html('<h1 style="color:#e6edf3;background:#0d1117;font:16px sans-serif;padding:40px">404</h1>', 404)
        full = os.path.abspath(os.path.join(APP_ROOT, rel))
        if not full.startswith(APP_ROOT) or not os.path.isfile(full):
            return self.send_html('<h1 style="color:#e6edf3;background:#0d1117;font:16px sans-serif;padding:40px">404 · %s</h1>' % esc(rel), 404)
        ext = os.path.splitext(full)[1].lower()
        ctype = MIME.get(ext) or mimetypes.guess_type(full)[0] or 'application/octet-stream'
        size = os.path.getsize(full)
        self.send_response(200)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(size))
        self.send_header('Cache-Control', 'no-store, must-revalidate')
        self.send_header('CDN-Cache-Control', 'no-store')
        self.end_headers()
        with open(full, 'rb') as f:
            shutil.copyfileobj(f, self.wfile)

    # ---- 管理后台（2026-11-26 升级为完整后台） -----------------------------
    def login_page(self, err=''):
        return """<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>管理员登录 · IP-MEDIC</title><style>%s</style></head><body>
<div class="login">
  <div class="brand" style="font-weight:750;letter-spacing:.06em">IP·MEDIC <span style="color:var(--muted);font-weight:400;font-size:11px;letter-spacing:.16em">ADMIN</span></div>
  <h1 style="margin-top:12px">管理员登录</h1>
  <p>本地数据库 · 学生扫码登录后上传的数据都在这里</p>
  %s
  <form method="post" action="/admin/login" class="row">
    <input type="password" name="pass" placeholder="管理员密码" autofocus>
    <button class="btn primary" type="submit">登录</button>
  </form>
  <p style="margin-top:14px">默认密码见启动日志或 <code>data/admin_hint.txt</code></p>
</div></body></html>""" % (CSS, ('<div class="alert err">%s</div>' % esc(err)) if err else '')

    def admin_login(self):
        n = int(self.headers.get('Content-Length') or 0)
        raw = self.rfile.read(n).decode('utf-8', 'replace') if n else ''
        form = urllib.parse.parse_qs(raw)
        pw = (form.get('pass') or [''])[0]
        if self.app.check_password(pw):
            tok = self.app.admin_token()
            return self.redirect('/admin', {'Set-Cookie': 'ipm_admin=%s; Path=/; HttpOnly; SameSite=Lax; Max-Age=%d'
                                                        % (tok, 7 * 86400)})
        return self.send_html(self.login_page('密码不正确'), 401)

    def admin_route(self, path, qs):
        if not self.is_admin():
            return self.send_html(self.login_page())
        if path in ('/admin/logout', '/admin/logout/'):
            return self.redirect('/admin', {'Set-Cookie': 'ipm_admin=; Path=/; Max-Age=0'})
        if path == '/admin/export.json':
            return self.admin_export()
        m = re.match(r'^/admin/user/(\d+)$', path)
        if m:
            return self.send_html(self.admin_user(int(m.group(1))))
        m = re.match(r'^/admin/profile/(\d+)\.json$', path)
        if m:
            return self.admin_profile_json(int(m.group(1)))
        view = (qs.get('view') or ['overview'])[0]
        page = int((qs.get('p') or ['1'])[0] or 1)
        q = (qs.get('q') or [''])[0]
        kind = (qs.get('kind') or [''])[0]
        uid = (qs.get('uid') or [''])[0]
        msg = (qs.get('msg') or [''])[0]
        err = (qs.get('err') or [''])[0]
        html = None
        if view == 'users':
            html = self.admin_users(page, q, msg, err)
        elif view == 'uploads':
            html = self.admin_uploads(page, q, kind, uid and int(uid), msg, err)
        elif view == 'logins':
            html = self.admin_logins(page, msg)
        elif view == 'settings':
            html = self.admin_settings(msg, err)
        else:
            html = self.admin_overview(msg, err)
        return self.send_html(html)

    def admin_post(self, path):
        if not self.is_admin():
            return self.redirect('/admin')
        n = int(self.headers.get('Content-Length') or 0)
        raw = self.rfile.read(n).decode('utf-8', 'replace') if n else ''
        form = urllib.parse.parse_qs(raw)
        m = re.match(r'^/admin/delete/(\d+)$', path)
        if m:
            self.app.db.delete_upload(int(m.group(1)))
            return self.redirect('/admin?view=uploads&msg=' + urllib.parse.quote('已删除文件'))
        m = re.match(r'^/admin/delete-user/(\d+)$', path)
        if m:
            self.app.db.delete_user(int(m.group(1)))
            return self.redirect('/admin?view=users&msg=' + urllib.parse.quote('已删除学生及其全部数据'))
        if path == '/admin/batch-delete':
            ids = (form.get('ids') or [''])[0].split(',')
            n_ok = 0
            for i in ids:
                if i.strip().isdigit() and self.app.db.delete_upload(int(i)):
                    n_ok += 1
            return self.redirect('/admin?view=uploads&msg=' + urllib.parse.quote('批量删除 %d 个文件' % n_ok))
        if path == '/admin/settings':
            old = (form.get('old') or [''])[0]
            new = (form.get('new') or [''])[0]
            new2 = (form.get('new2') or [''])[0]
            if not self.app.check_password(old):
                return self.redirect('/admin?view=settings&err=' + urllib.parse.quote('原密码不正确'))
            if len(new) < 6:
                return self.redirect('/admin?view=settings&err=' + urllib.parse.quote('新密码至少 6 位'))
            if new != new2:
                return self.redirect('/admin?view=settings&err=' + urllib.parse.quote('两次输入不一致'))
            self.app.set_password(new)
            return self.redirect('/admin?view=settings&msg=' + urllib.parse.quote('管理员密码已更新（下次登录用新密码）'))
        return self.redirect('/admin')

    def admin_export(self):
        db = self.app.db
        data = {
            'generated_at': now(),
            'stats': db.stats(),
            'users': db.q('SELECT * FROM users ORDER BY id'),
            'uploads': [{k: v for k, v in u.items() if k != 'path'} for u in db.uploads(limit=100000)],
            'logins': db.q('SELECT * FROM logins ORDER BY id DESC LIMIT 5000'),
        }
        b = json.dumps(data, ensure_ascii=False, indent=2).encode('utf-8')
        self.send_response(200)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Disposition', 'attachment; filename="ipmedic-export-%s.json"' % today())
        self.send_header('Content-Length', str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def admin_profile_json(self, uid):
        prof = self.app.db.profile(uid)
        b = json.dumps(prof or {}, ensure_ascii=False, indent=2).encode('utf-8')
        self.send_response(200)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Disposition', 'attachment; filename="ipmedic-profile-%d.json"' % uid)
        self.send_header('Content-Length', str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    # ---------- 视图 ----------
    def admin_overview(self, msg='', err=''):
        db = self.app.db
        st = db.stats()
        size = db.size_stats()
        up = db.trend_uploads(14)
        lg = db.trend_logins(14)
        days = []
        for i in range(13, -1, -1):
            d = time.strftime('%Y-%m-%d', time.localtime(time.time() - i * 86400))
            days.append((d[5:], up.get(d, 0), lg.get(d, 0)))
        mx = max([max(a[1], a[2]) for a in days] + [1])
        bars = ''.join(
            '<div class="col" title="%s 上传 %d / 登录 %d">'
            '<b>%d</b><i style="height:%dpx;background:#2f81f7"></i>'
            '<i style="height:%dpx;background:#3fb950;opacity:.7"></i>'
            '<span>%s</span></div>'
            % (d, u, l, u, max(2, int(u / mx * 84)), max(1, int(l / mx * 84)), d)
            for d, u, l in days)
        kinds = db.kind_stats()
        kmax = max([k['c'] for k in kinds] + [1])
        krows = ''.join('<div class="bar"><span>%s</span><span class="track"><i style="width:%d%%"></i></span>'
                        '<span class="right mono">%d · %s</span></div>'
                        % (esc(k['kind'] or '其他'), int(k['c'] / kmax * 100), k['c'], human(k['b']))
                        for k in kinds) or '<div class="empty">还没有上传</div>'
        tops = db.top_users(6)
        trows = ''.join('<div class="bar"><span><a href="/admin/user/%d">%s</a></span>'
                        '<span class="track"><i style="width:%d%%"></i></span>'
                        '<span class="right mono">%d · %s</span></div>'
                        % (t['id'], esc(t['name']), int((t['c'] or 0) / max([x['c'] or 0 for x in tops] + [1]) * 100),
                           t['c'] or 0, human(t['b']))
                        for t in tops) or '<div class="empty">还没有学生</div>'
        recent = db.uploads_page(page=1, per=8)
        rrows = ''.join(self._upload_row(u, compact=True) for u in recent) or '<tr><td colspan="6" class="empty">还没有上传</td></tr>'
        logs = db.logins_page(page=1, per=8)
        lrows = ''.join('<tr><td class="mono muted">%s</td><td>%s</td><td class="mono">%s</td>'
                        '<td class="mono muted">%s</td><td class="mono muted nowrap">%s</td></tr>'
                        % (esc(x['created_at']), esc(x['user_name'] or '-'), esc(x['code'] or '-'),
                           esc(x['ip'] or '-'), esc((x['ua'] or '-')[:46]))
                        for x in logs) or '<tr><td colspan="5" class="empty">还没有登录记录</td></tr>'
        body = """
<div class="kpis">
  <div class="kpi"><b>%d</b><span>总用户</span></div>
  <div class="kpi a"><b>%d</b><span>今日活跃</span></div>
  <div class="kpi g"><b>%d</b><span>总文件</span></div>
  <div class="kpi w"><b>%d</b><span>今日上传</span></div>
  <div class="kpi"><b>%s</b><span>占用空间</span></div>
  <div class="kpi"><b>%d</b><span>今日登录</span></div>
</div>

<div class="grid2">
  <div class="card"><div class="card-hd"><span>近 14 天</span><span class="hint">蓝=上传 · 绿=登录</span></div>
    <div class="card-bd"><div class="trend">%s</div></div></div>
  <div class="card"><div class="card-hd"><span>文件类型分布</span></div>
    <div class="card-bd"><div class="bars">%s</div></div></div>
</div>

<div class="grid2">
  <div class="card"><div class="card-hd"><span>上传最多的学生</span></div>
    <div class="card-bd"><div class="bars">%s</div></div></div>
  <div class="card"><div class="card-hd"><span>数据概况</span></div>
    <div class="card-bd">
      <div class="kv"><span class="k">学生档案</span><span>%d 份</span></div>
      <div class="kv"><span class="k">登录记录</span><span>%d 条</span></div>
      <div class="kv"><span class="k">上传占用</span><span>%s</span></div>
      <div class="kv"><span class="k">数据库</span><span class="mono">data/ipmedic.db</span></div>
      <div class="kv"><span class="k">快捷操作</span><span><a href="/admin/export.json">导出 JSON</a> · <a href="/go" target="_blank">打开前端</a></span></div>
    </div></div>
</div>

<div class="card"><div class="card-hd"><span>最近上传</span><span class="grow"></span><a class="btn sm" href="/admin?view=uploads">全部</a></div>
  <table><thead><tr><th>ID</th><th>学生</th><th>文件</th><th>类型</th><th class="right">大小</th><th>时间</th></tr></thead>
  <tbody>%s</tbody></table></div>

<div class="card"><div class="card-hd"><span>最近登录</span><span class="grow"></span><a class="btn sm" href="/admin?view=logins">全部</a></div>
  <table><thead><tr><th>时间</th><th>姓名</th><th>学号</th><th>IP</th><th>UA</th></tr></thead><tbody>%s</tbody></table></div>
""" % (st['users'], st['today_users'], st['uploads'], st['today_uploads'], human(st['bytes']),
       st['today_logins'], bars, krows, trows,
       size['profiles'], size['logins'], human(size['uploads']), rrows, lrows)
        return layout('总览', body, 'overview', '账号、上传、登录一眼看全', msg, err)

    def admin_users(self, page=1, q='', msg='', err=''):
        db = self.app.db
        per = 20
        total = db.users_count(q)
        rows = db.users_page(q, page, per)
        body_rows = ''
        for u in rows:
            pct = db.profile_filled(u['id'])
            body_rows += ('<tr><td class="mono muted">%d</td>'
                          '<td><a href="/admin/user/%d"><b>%s</b></a></td>'
                          '<td class="mono">%s</td><td>%s</td><td>%s</td>'
                          '<td><span class="tagk %s">%d%%</span></td>'
                          '<td class="right mono">%d</td><td class="right mono">%s</td>'
                          '<td class="mono muted nowrap">%s</td>'
                          '<td class="nowrap"><a class="btn sm" href="/admin/user/%d">查看</a> '
                          '<a class="btn sm" href="/admin/profile/%d.json">档案</a></td></tr>'
                          % (u['id'], u['id'], esc(u['name']), esc(u['code']), esc(u['college'] or '-'),
                             esc((u['major'] or u['role'] or '-')), 'doc' if pct >= 60 else 'other', pct,
                             u['ups'] or 0, human(u['bytes']), esc(u['last_login'] or '-'),
                             u['id'], u['id']))
        body = """
<div class="card">
  <div class="filters">
    <form class="inline" method="get" action="/admin">
      <input type="hidden" name="view" value="users">
      <input type="search" name="q" value="%s" placeholder="搜姓名 / 学号 / 学院">
      <button class="btn" type="submit">搜索</button>
      %s
    </form>
    <span class="grow"></span>
    <a class="btn" href="/admin/export.json">导出全部 JSON</a>
  </div>
  <table><thead><tr><th>ID</th><th>姓名</th><th>学号/工号</th><th>学院</th><th>专业/身份</th>
  <th>档案完整度</th><th class="right">上传</th><th class="right">占用</th><th>最近登录</th><th>操作</th></tr></thead>
  <tbody>%s</tbody></table>
  %s
</div>
<div class="card"><div class="card-hd"><span>说明</span></div><div class="card-bd small muted">
学生扫码 → 登录（姓名+学号+学院）后自动建号；同一学号再次登录回到原账号。删除学生会连同其上传文件与档案一起删除（不可恢复）。
</div></div>
""" % (esc(q), ('<a class="btn sm" href="/admin?view=users">清除筛选</a>' if q else ''),
       body_rows or '<tr><td colspan="10" class="empty">没有匹配的学生</td></tr>',
       pager(total, page, per, '/admin?view=users', 'q=' + urllib.parse.quote(q) if q else ''))
        return layout('学生', body, 'users', '共 %d 人' % total, msg, err)

    def _upload_row(self, u, compact=False):
        mime = (u.get('mime') or '')
        if mime.startswith('image/'):
            thumb = '<img class="thumb" src="/files/%d" alt="%s" loading="lazy">' % (u['id'], esc(u['name']))
        else:
            ext = (u.get('name') or '').rsplit('.', 1)[-1][:5].upper() if '.' in (u.get('name') or '') else 'FILE'
            thumb = '<span class="fileicon">%s</span>' % esc(ext)
        who = '<a href="/admin/user/%d">%s</a><div class="mono muted">%s</div>' % (
            u.get('uid') or 0, esc(u.get('user_name') or '-'), esc(u.get('user_code') or '-'))
        if compact:
            return ('<tr><td class="mono muted">%d</td><td>%s</td><td>%s</td><td>%s</td>'
                    '<td class="right mono">%s</td><td class="mono muted nowrap">%s</td></tr>'
                    % (u['id'], who, esc(u['name']), kind_tag(u['kind']), human(u['size']), esc(u['created_at'])))
        return ('<tr><td><input type="checkbox" name="ids" value="%d" form="bulkform"></td>'
                '<td class="mono muted">%d</td><td>%s</td>'
                '<td><div style="display:flex;gap:8px;align-items:center">%s<div><div>%s</div>'
                '<div class="mono muted">%s</div></div></div></td>'
                '<td>%s</td><td class="right mono">%s</td><td class="mono muted nowrap">%s</td>'
                '<td class="nowrap"><a class="btn sm" href="/files/%d" target="_blank">打开</a> '
                '<form class="inline" method="post" action="/admin/delete/%d" onsubmit="return confirm(\'删除这个文件？不可恢复\')">'
                '<button class="btn sm red" type="submit">删除</button></form></td></tr>'
                % (u['id'], u['id'], who, thumb, esc(u['name']), esc(u.get('note') or ''),
                   kind_tag(u['kind']), human(u['size']), esc(u['created_at']), u['id'], u['id']))

    def admin_uploads(self, page=1, q='', kind='', uid=None, msg='', err=''):
        db = self.app.db
        per = 20
        total = db.uploads_count(q, kind, uid)
        rows = db.uploads_page(q, kind, uid, page, per)
        trs = ''.join(self._upload_row(u) for u in rows) or '<tr><td colspan="8" class="empty">没有匹配的文件</td></tr>'
        kinds = db.kind_stats()
        kopts = '<option value="">全部类型</option>' + ''.join(
            '<option value="%s"%s>%s（%d）</option>' % (esc(k['kind']), ' selected' if k['kind'] == kind else '', esc(k['kind'] or '其他'), k['c'])
            for k in kinds)
        userinfo = ''
        if uid:
            u = db.user(uid)
            if u:
                userinfo = '<span class="chip">%s · %s</span>' % (esc(u['name']), esc(u['code']))
        base = '/admin?view=uploads'
        extra = urllib.parse.urlencode({k: v for k, v in [('q', q), ('kind', kind), ('uid', uid or '')] if v})
        body = """
<div class="card">
  <div class="filters">
    <form class="inline" method="get" action="/admin">
      <input type="hidden" name="view" value="uploads">
      <input type="search" name="q" value="%s" placeholder="搜文件名 / 备注 / 学生">
      <select name="kind">%s</select>
      <button class="btn" type="submit">筛选</button>
      <a class="btn sm" href="/admin?view=uploads">清除</a>
    </form>
    <span class="grow"></span>
    %s
    <span class="chip">共 %d 个 · %s</span>
  </div>
  <form id="bulkform" method="post" action="/admin/batch-delete"></form>
  <table><thead><tr><th style="width:34px"></th><th>ID</th><th>学生</th><th>文件</th><th>类型</th>
  <th class="right">大小</th><th>时间</th><th>操作</th></tr></thead>
  <tbody>%s</tbody></table>
  <div class="pager"><button class="btn sm red" type="submit" form="bulkform"
    onclick="return confirm('删除选中的文件？不可恢复')">删除选中</button>
    <span class="grow"></span><span>共 %d 条</span></div>
  %s
</div>
""" % (esc(q), kopts, userinfo, total, human(sum(u['size'] for u in rows)),
       trs, total, pager(total, page, per, base, extra))
        return layout('上传文件', body, 'uploads', '共 %d 个文件' % total, msg, err)

    def admin_logins(self, page=1, msg=''):
        db = self.app.db
        per = 30
        total = db.logins_count()
        rows = db.logins_page(page, per)
        trs = ''.join('<tr><td class="mono muted">%d</td><td class="mono muted nowrap">%s</td>'
                      '<td>%s</td><td class="mono">%s</td><td class="mono muted">%s</td>'
                      '<td class="mono muted nowrap">%s</td><td class="mono muted nowrap">%s</td></tr>'
                      % (x['id'], esc(x['created_at']), esc(x['user_name'] or '-'), esc(x['code'] or '-'),
                         esc(x['action'] or '-'), esc(x['ip'] or '-'), esc((x['ua'] or '-')[:52]))
                      for x in rows) or '<tr><td colspan="7" class="empty">还没有登录记录</td></tr>'
        body = """
<div class="card">
  <div class="card-hd"><span>登录审计</span><span class="hint">谁在什么时候从哪台设备扫了码</span>
    <span class="grow"></span><span class="chip">共 %d 条</span></div>
  <table><thead><tr><th>ID</th><th>时间</th><th>姓名</th><th>学号</th><th>动作</th><th>IP</th><th>UA</th></tr></thead>
  <tbody>%s</tbody></table>
  %s
</div>
""" % (total, trs, pager(total, page, per, '/admin?view=logins'))
        return layout('登录审计', body, 'logins', '共 %d 条登录记录' % total, msg)

    def admin_settings(self, msg='', err=''):
        db = self.app.db
        size = db.size_stats()
        import os as _os
        db_path = _os.path.join(self.app.data_dir, 'ipmedic.db')
        try:
            db_size = human(_os.path.getsize(db_path))
        except Exception:
            db_size = '-'
        body = """
<div class="grid2">
  <div class="card"><div class="card-hd"><span>修改管理员密码</span></div>
    <div class="card-bd">
      <form method="post" action="/admin/settings" class="row" style="display:grid;gap:10px;max-width:360px">
        <input type="password" name="old" placeholder="原密码" required>
        <input type="password" name="new" placeholder="新密码（至少 6 位）" required>
        <input type="password" name="new2" placeholder="再输一遍新密码" required>
        <button class="btn primary" type="submit">保存新密码</button>
      </form>
      <p class="small muted" style="margin-top:12px">密码会写入 <span class="mono">data/admin_hint.txt</span> 并立即生效；启动时用 <span class="mono">--admin-pass</span> 或环境变量 <span class="mono">IPM_ADMIN_PASS</span> 也可以覆盖。</p>
    </div></div>
  <div class="card"><div class="card-hd"><span>运行环境</span></div>
    <div class="card-bd">
      <div class="kv"><span class="k">数据目录</span><span class="mono">%s</span></div>
      <div class="kv"><span class="k">数据库</span><span class="mono">ipmedic.db · %s</span></div>
      <div class="kv"><span class="k">上传文件</span><span>%d 个 · %s</span></div>
      <div class="kv"><span class="k">档案</span><span>%d 份</span></div>
      <div class="kv"><span class="k">登录记录</span><span>%d 条</span></div>
      <div class="kv"><span class="k">当前会话</span><span>管理员（7 天有效）</span></div>
    </div></div>
</div>
<div class="card"><div class="card-hd"><span>数据导出与备份</span></div>
  <div class="card-bd">
    <p class="small muted">全部用户、上传清单、登录记录（不含文件本体）导出为一个 JSON；文件本体请直接备份 <span class="mono">data/uploads/</span> 目录。</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <a class="btn primary" href="/admin/export.json">导出 JSON</a>
      <a class="btn" href="/admin?view=uploads">去看上传文件</a>
      <a class="btn" href="/admin?view=users">去看学生</a>
    </div>
  </div></div>
<div class="card"><div class="card-hd"><span>安全提醒</span></div>
  <div class="card-bd small muted">
    ① 不要把 <span class="mono">/admin</span> 长期暴露在公网；② 定期更换管理员密码；③ 备份时连同整个 <span class="mono">data/</span> 目录一起复制（含密钥与原始文件）；④ 删除操作不可恢复。
  </div></div>
""" % (esc(self.app.data_dir), db_size, size['users'], human(size['uploads']), size['profiles'], size['logins'])
        return layout('设置', body, 'settings', '管理员密码 · 运行环境 · 备份', msg, err)

    def admin_user(self, uid):
        db = self.app.db
        u = db.user(uid)
        if not u:
            return layout('用户不存在', '<div class="card"><div class="card-bd empty">没有这个用户</div></div>', 'users')
        prof = db.profile(uid) or {}
        p = prof.get('profile') if isinstance(prof, dict) and 'profile' in prof else (prof or {})
        if not isinstance(p, dict):
            p = {}
        ups = db.uploads_by_user(uid)
        fill = db.profile_filled(uid)
        mats = p.get('materials') or []
        mrows = ''.join('<tr><td>%s</td><td class="mono">%s</td><td class="mono">%s</td><td class="mono">%s</td>'
                        '<td class="right mono">%s</td></tr>'
                        % (esc(m.get('what') or '-'), '✓' if m.get('fast') else '—',
                           '✓' if m.get('asked') else '—', '✓' if m.get('proof') else '—',
                           esc(m.get('times') or 0))
                        for m in mats) or '<tr><td colspan="5" class="empty">没有填写素材</td></tr>'
        ups_tr = ''.join('<tr><td class="mono muted">%d</td><td>%s</td><td>%s</td><td class="right mono">%s</td>'
                         '<td class="mono muted nowrap">%s</td>'
                         '<td><a class="btn sm" href="/files/%d" target="_blank">打开</a></td></tr>'
                         % (x['id'], esc(x['name']), kind_tag(x['kind']), human(x['size']),
                            esc(x['created_at']), x['id'])
                         for x in ups) or '<tr><td colspan="6" class="empty">还没有上传</td></tr>'
        body = """
<div class="card"><div class="card-hd"><a href="/admin?view=users">← 返回学生列表</a><span class="grow"></span>
  <a class="btn sm" href="/admin/profile/%d.json">下载档案 JSON</a>
  <form class="inline" method="post" action="/admin/delete-user/%d"
    onsubmit="return confirm('删除该学生及其全部上传与档案？不可恢复')">
    <button class="btn sm red" type="submit">删除该学生</button></form></div>
  <div class="card-bd">
    <div class="grid2">
      <div>
        <div class="kv"><span class="k">姓名</span><span><b>%s</b></span></div>
        <div class="kv"><span class="k">学号/工号</span><span class="mono">%s</span></div>
        <div class="kv"><span class="k">学院</span><span>%s</span></div>
        <div class="kv"><span class="k">专业/身份</span><span>%s</span></div>
        <div class="kv"><span class="k">创建</span><span class="mono">%s</span></div>
        <div class="kv"><span class="k">最近登录</span><span class="mono">%s</span></div>
      </div>
      <div>
        <div class="kv"><span class="k">档案完整度</span><span><b>%d%%</b>（姓名/五问/代表作/一句话）</span></div>
        <div class="kv"><span class="k">上传</span><span>%d 个 · %s</span></div>
        <div class="kv"><span class="k">一句话</span><span>%s</span></div>
        <div class="kv"><span class="k">当前台阶</span><span>%s</span></div>
        <div class="kv"><span class="k">授权签署</span><span>%s</span></div>
        <div class="kv"><span class="k">二维码核验</span><span>%s</span></div>
      </div>
    </div>
  </div></div>

<div class="card"><div class="card-hd"><span>五问</span></div><div class="card-bd">
  <div class="kv"><span class="k">你是谁</span><span>%s</span></div>
  <div class="kv"><span class="k">做什么</span><span>%s</span></div>
  <div class="kv"><span class="k">怎么做</span><span>%s</span></div>
  <div class="kv"><span class="k">能提供什么</span><span>%s</span></div>
  <div class="kv"><span class="k">如何联系</span><span>%s</span></div>
</div></div>

<div class="card"><div class="card-hd"><span>素材三栏</span></div>
  <table><thead><tr><th>事</th><th>更快/更好</th><th>被要过</th><th>有证据</th><th class="right">次数</th></tr></thead>
  <tbody>%s</tbody></table></div>

<div class="card"><div class="card-hd"><span>上传（%d）</span></div>
  <table><thead><tr><th>ID</th><th>文件</th><th>类型</th><th class="right">大小</th><th>时间</th><th>操作</th></tr></thead>
  <tbody>%s</tbody></table></div>
""" % (uid, uid, esc(u['name']), esc(u['code']), esc(u['college'] or '-'),
       esc(u['major'] or u['role'] or '-'), esc(u['created_at']), esc(u['last_login'] or '-'),
       fill, len(ups), human(sum(x['size'] for x in ups)),
       esc(p.get('sentence') or '-'), esc(p.get('stair') or '-'),
       '✓ 已签' if p.get('authSigned') else '未签', '✓ 已核' if p.get('qrVerified') or p.get('qrReady') else '待核',
       esc(p.get('q1') or '-'), esc(p.get('q2') or '-'), esc(p.get('q3') or '-'),
       esc(p.get('q4') or '-'), esc(p.get('q5') or '-'), mrows, len(ups), ups_tr)
        return layout('学生 · ' + u['name'], body, 'users', '%s · %s' % (u['name'], u['code']))

# ----------------------------------------------------------------------- App
class App:
    def __init__(self, data_dir, admin_pass=None):
        self.data_dir = os.path.abspath(data_dir)
        self.upload_dir = os.path.join(self.data_dir, 'uploads')
        os.makedirs(self.upload_dir, exist_ok=True)
        self.db = DB(os.path.join(self.data_dir, 'ipmedic.db'))
        key_file = os.path.join(self.data_dir, 'secret.key')
        if os.path.exists(key_file):
            self.secret = open(key_file, 'rb').read().strip()
        else:
            self.secret = secrets.token_bytes(32)
            with open(key_file, 'wb') as f:
                f.write(self.secret)
        if admin_pass:
            self.admin_pass = admin_pass
        else:
            hint = os.path.join(self.data_dir, 'admin_hint.txt')
            if os.path.exists(hint):
                self.admin_pass = open(hint, encoding='utf-8').read().strip().splitlines()[0]
            else:
                self.admin_pass = 'ipm-' + secrets.token_hex(4)
                with open(hint, 'w', encoding='utf-8') as f:
                    f.write(self.admin_pass + '\n（管理员密码，改完可删掉本文件；也可用环境变量 IPM_ADMIN_PASS 覆盖）\n')

    def check_password(self, pw):
        return bool(pw) and hmac.compare_digest(str(pw), str(self.admin_pass))

    def set_password(self, pw):
        self.admin_pass = str(pw)
        try:
            with open(os.path.join(self.data_dir, 'admin_hint.txt'), 'w', encoding='utf-8') as f:
                f.write(self.admin_pass + '\n（管理员密码，改完可删掉本文件；也可用环境变量 IPM_ADMIN_PASS 覆盖）\n')
        except Exception:
            pass

    def admin_token(self):
        ts = str(int(time.time()))
        sig = hmac.new(self.secret, ('admin|' + ts).encode(), hashlib.sha256).hexdigest()[:32]
        return base64.urlsafe_b64encode(('%s|%s' % (ts, sig)).encode()).decode()

    def check_admin(self, tok):
        if not tok:
            return False
        try:
            raw = base64.urlsafe_b64decode(tok.encode()).decode()
            ts, sig = raw.split('|', 1)
            if time.time() - int(ts) > 7 * 86400:
                return False
            want = hmac.new(self.secret, ('admin|' + ts).encode(), hashlib.sha256).hexdigest()[:32]
            return hmac.compare_digest(sig, want)
        except Exception:
            return False


def main():
    ap = argparse.ArgumentParser(description='IP-MEDIC 后端（静态站点 + SQLite + 上传 + 管理后台）')
    ap.add_argument('--port', type=int, default=int(os.environ.get('PORT') or 8000))
    ap.add_argument('--bind', default=os.environ.get('IPM_BIND') or '0.0.0.0')
    ap.add_argument('--data-dir', default=os.environ.get('IPM_DATA_DIR') or os.path.join(HERE, 'data'))
    ap.add_argument('--admin-pass', default=os.environ.get('IPM_ADMIN_PASS') or None)
    args = ap.parse_args()
    app = App(args.data_dir, args.admin_pass)
    Handler.app = app  # type: ignore
    srv = ThreadingHTTPServer((args.bind, args.port), Handler)
    print('IP-MEDIC 后端已启动')
    print('  站点    : http://%s:%d/  （学生扫码入口 /go）' % (args.bind, args.port))
    print('  管理后台: http://%s:%d/admin' % (args.bind, args.port))
    print('  数据库  : %s' % os.path.join(app.data_dir, 'ipmedic.db'))
    print('  上传目录: %s' % app.upload_dir)
    print('  管理员密码: %s' % app.admin_pass)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print('\nbye')
    return 0


if __name__ == '__main__':
    sys.exit(main())
