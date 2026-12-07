#!/usr/bin/env bash
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "请使用 sudo 运行本脚本: sudo bash deploy/bootstrap-ubuntu.sh" >&2
  exit 1
fi

DEPLOY_DIR="${DEPLOY_DIR:-/opt/botc-replay-player}"
TARGET_USER="${SUDO_USER:-ubuntu}"

echo "[1/4] 安装系统基础工具并配置 Docker CE（优先使用阿里云国内镜像）..."
apt-get update -y
apt-get install -y ca-certificates curl gnupg git rsync sqlite3

install -m 0755 -d /etc/apt/keyrings
if ! curl -fsSL https://mirrors.aliyun.com/docker-ce/linux/ubuntu/gpg | gpg --dearmor --yes -o /etc/apt/keyrings/docker.gpg; then
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg | gpg --dearmor --yes -o /etc/apt/keyrings/docker.gpg
fi
chmod a+r /etc/apt/keyrings/docker.gpg

. /etc/os-release
ARCH="$(dpkg --print-architecture)"
CODENAME="${VERSION_CODENAME}"

cat > /etc/apt/sources.list.d/docker.list <<EOF
deb [arch=${ARCH} signed-by=/etc/apt/keyrings/docker.gpg] https://mirrors.aliyun.com/docker-ce/linux/ubuntu ${CODENAME} stable
EOF

if ! apt-get update -y; then
  cat > /etc/apt/sources.list.d/docker.list <<EOF
deb [arch=${ARCH} signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu ${CODENAME} stable
EOF
  apt-get update -y
fi

apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

echo "[2/4] 配置 Docker 国内镜像加速..."
mkdir -p /etc/docker
if [[ ! -f /etc/docker/daemon.json ]]; then
  cat > /etc/docker/daemon.json <<'EOF'
{
  "registry-mirrors": [
    "https://mirror.ccs.tencentyun.com",
    "https://docker.m.daocloud.io"
  ],
  "log-driver": "json-file",
  "log-opts": {
    "max-size": "10m",
    "max-file": "3"
  }
}
EOF
fi

systemctl enable docker
systemctl restart docker

echo "[3/4] 初始化部署目录 ${DEPLOY_DIR} 与数据卷权限..."
mkdir -p "${DEPLOY_DIR}/data/uploads"
chown -R 1000:1000 "${DEPLOY_DIR}/data"
if id "${TARGET_USER}" >/dev/null 2>&1; then
  usermod -aG docker "${TARGET_USER}"
  chown "${TARGET_USER}:${TARGET_USER}" "${DEPLOY_DIR}"
fi

echo "[4/4] 初始化完成。"
echo "下一步："
echo "1. 重新登录 SSH 使 docker 用户组生效，或执行: newgrp docker"
echo "2. 在 ${DEPLOY_DIR} 克隆仓库、复制 .env.example 为 .env 并设置 ADMIN_PASSWORD_HASH"
echo "3. 执行 docker compose up -d --build 启动服务"
