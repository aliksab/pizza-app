#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
umask 077
if [ -e .env ]; then echo '.env уже существует'; exit 1; fi
set -C
cat >.env <<ENV
DB_PASSWORD=$(openssl rand -hex 24)
OWNER_PASSWORD=$(openssl rand -hex 20)
STAFF_PASSWORD=$(openssl rand -hex 20)
NEXTAUTH_SECRET=$(openssl rand -hex 32)
NEXTAUTH_URL=http://localhost:3000
APP_URL=http://localhost:3000
PORT_WEB=3000
DEMO=${DEMO:-false}
YOOKASSA_TEST=true
YOOKASSA_SECRET=
YOOKASSA_SHOP_ID=
VAT_CODE=
DELIVERY_VAT_CODE=
TAX_SYSTEM=
TG_CHAT=
TG_TOKEN=
MAX_CHAT=
MAX_TOKEN=
POS_URL=
POS_KEY=
RESEND_API_KEY=
EMAIL_FROM=
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GITHUB_ID=
GITHUB_SECRET=
ENV
echo 'Пароли владельца и сотрудника сохранены в .env'
