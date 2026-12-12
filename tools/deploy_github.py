# -*- coding: utf-8 -*-
"""用 GitHub Desktop 已登录的账号凭据，把静态前端部署到 GitHub Pages"""
import base64
import json
import os
import sys
import time
import urllib.error
import urllib.request

try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass

TOKEN_FILE = os.path.join(os.environ.get('TEMP', '/tmp'), 'gh_token_bytes.bin')
OWNER_HINT = 'canon18200'
REPO = 'ip-medic-app'
SITE_DIR = os.path.join('交付', 'Netlify-前端')
API = 'https://api.github.com'


def token():
    raw = open(TOKEN_FILE, 'rb').read()
    return raw.decode('utf-8').strip()


def call(method, path, payload=None, tok=None, expect=(200, 201, 204)):
    url = API + path
    data = json.dumps(payload).encode('utf-8') if payload is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers={
        'Authorization': 'token ' + (tok or TOKEN),
        'Accept': 'application/vnd.github+json',
        'User-Agent': 'ipmedic-deploy',
        'Content-Type': 'application/json',
    })
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            body = r.read().decode('utf-8')
            return r.status, (json.loads(body) if body.strip() else {})
    except urllib.error.HTTPError as e:
        body = e.read().decode('utf-8', 'replace')
        if e.code in expect:
            try:
                return e.code, json.loads(body)
            except Exception:
                return e.code, {'raw': body}
        raise RuntimeError('%s %s -> %s %s' % (method, path, e.code, body[:400]))


TOKEN = token()
status, me = call('GET', '/user')
login = me.get('login')
print('登录账号:', login)

# 1) 仓库
status, repo = call('GET', '/repos/%s/%s' % (login, REPO), expect=(200, 404))
if status == 404:
    code, repo = call('POST', '/user/repos', {
        'name': REPO, 'private': False, 'auto_init': True,
        'description': 'IP-MEDIC 个人 IP 矩阵体检与孵化系统 · 前端',
    })
    print('已创建仓库:', repo.get('full_name'))
    time.sleep(2)
else:
    print('仓库已存在:', repo.get('full_name'))
branch = repo.get('default_branch') or 'main'

# 2) 取当前 head
code, ref = call('GET', '/repos/%s/%s/git/ref/heads/%s' % (login, REPO, branch), expect=(200, 404))
head_sha = ref.get('object', {}).get('sha') if code == 200 else None
parent_tree = None
if head_sha:
    code, commit = call('GET', '/repos/%s/%s/git/commits/%s' % (login, REPO, head_sha))
    parent_tree = commit.get('tree', {}).get('sha')

# 3) 上传文件为 blob
files = []
for root, dirs, names in os.walk(SITE_DIR):
    for n in names:
        full = os.path.join(root, n)
        rel = os.path.relpath(full, SITE_DIR).replace('\\', '/')
        files.append((rel, full))
print('待上传文件:', len(files))

tree = []
for rel, full in files:
    content = open(full, 'rb').read()
    code, blob = call('POST', '/repos/%s/%s/git/blobs' % (login, REPO), {
        'content': base64.b64encode(content).decode('ascii'),
        'encoding': 'base64',
    })
    tree.append({'path': rel, 'mode': '100644', 'type': 'blob', 'sha': blob['sha']})
print('blob 上传完成')

# 4) tree / commit / 更新分支
payload = {'tree': tree}
if parent_tree:
    payload['base_tree'] = parent_tree
code, new_tree = call('POST', '/repos/%s/%s/git/trees' % (login, REPO), payload)
commit_payload = {'message': 'deploy: IP-MEDIC 前端（%s）' % time.strftime('%Y-%m-%d %H:%M'), 'tree': new_tree['sha']}
if head_sha:
    commit_payload['parents'] = [head_sha]
code, new_commit = call('POST', '/repos/%s/%s/git/commits' % (login, REPO), commit_payload)
if head_sha:
    call('PATCH', '/repos/%s/%s/git/refs/heads/%s' % (login, REPO, branch), {'sha': new_commit['sha'], 'force': False})
else:
    call('POST', '/repos/%s/%s/git/refs' % (login, REPO), {'ref': 'refs/heads/' + branch, 'sha': new_commit['sha']})
print('已提交:', new_commit['sha'][:12], '→ 分支', branch)

# 5) 开启 GitHub Pages
code, pages = call('GET', '/repos/%s/%s/pages' % (login, REPO), expect=(200, 404))
if code == 404:
    code, pages = call('POST', '/repos/%s/%s/pages' % (login, REPO), {'source': {'branch': branch, 'path': '/'}}, expect=(201, 200))
    print('已开启 GitHub Pages')
else:
    code, pages = call('PUT', '/repos/%s/%s/pages' % (login, REPO), {'source': {'branch': branch, 'path': '/'}}, expect=(204, 200))
    print('已更新 GitHub Pages 源')
url = pages.get('html_url') or ('https://%s.github.io/%s/' % (login, REPO))
print('PAGES_URL=' + url)
print('DEPLOY_OK')
