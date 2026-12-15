#!/usr/bin/env bash
# Creates everything MediLink needs to run its services securely:
#   certs/          a private CA, the EMR's TLS server certificate and MediLink's client certificate
#   .env            secrets read by docker compose (Orthanc account, CDSS API key, EMR console sign-in)
#   ohif/htpasswd   sign-in for the OHIF viewer gateway
# and adds the matching settings to backend/.env when they are missing.
# Safe to run again: existing files and settings are kept. Delete certs/ to issue new certificates.
set -euo pipefail
cd "$(dirname "$0")/.."

command -v openssl >/dev/null || { echo "openssl is required"; exit 1; }
rand() { openssl rand -base64 36 | tr -dc 'A-Za-z0-9' | head -c 32; }

# ---- certificates --------------------------------------------------------
mkdir -p certs
if [ ! -f certs/ca.crt ]; then
  echo "Creating the MediLink certificate authority and certificates in certs/"
  openssl req -x509 -newkey rsa:3072 -nodes -days 825 -subj "/CN=MediLink Local CA" \
    -keyout certs/ca.key -out certs/ca.crt 2>/dev/null
  issue() { # name, CN, extensions
    openssl req -newkey rsa:2048 -nodes -subj "/CN=$2" -keyout "certs/$1.key" -out "certs/$1.csr" 2>/dev/null
    printf '%s\n' "$3" > "certs/$1.ext"
    openssl x509 -req -in "certs/$1.csr" -CA certs/ca.crt -CAkey certs/ca.key -CAcreateserial \
      -days 825 -sha256 -extfile "certs/$1.ext" -out "certs/$1.crt" 2>/dev/null
    rm "certs/$1.csr" "certs/$1.ext"
  }
  issue emr-server localhost "subjectAltName=DNS:localhost,DNS:emr,IP:127.0.0.1
extendedKeyUsage=serverAuth"
  issue medilink-client medilink-api "extendedKeyUsage=clientAuth"
  chmod 600 certs/*.key
fi

# ---- docker compose secrets ----------------------------------------------
touch .env
setenv() { grep -q "^$1=" "$2" 2>/dev/null || echo "$1=$3" >> "$2"; }
setenv ORTHANC_USERNAME .env medilink
setenv ORTHANC_PASSWORD .env "$(rand)"
setenv CDSS_API_KEY .env "$(rand)"
setenv EMR_CONSOLE_USER .env admin
setenv EMR_CONSOLE_PASSWORD .env "$(rand)"
set -a; . ./.env; set +a
chmod 600 .env

# ---- OHIF gateway ----------------------------------------------------------
# The gateway signs viewers in, then adds the Orthanc credentials itself, so the
# browser never holds the PACS password.
setenv OHIF_USER .env viewer
setenv OHIF_PASSWORD .env "$(rand)"
set -a; . ./.env; set +a
printf '%s:%s\n' "$OHIF_USER" "$(openssl passwd -apr1 "$OHIF_PASSWORD")" > ohif/htpasswd
setenv ORTHANC_BASIC_AUTH .env "$(printf '%s:%s' "$ORTHANC_USERNAME" "$ORTHANC_PASSWORD" | base64 | tr -d '\n')"

# ---- backend/.env ----------------------------------------------------------
if [ -f backend/.env ]; then
  root=$(pwd)
  setenv ORTHANC_USERNAME backend/.env "\"$ORTHANC_USERNAME\""
  setenv ORTHANC_PASSWORD backend/.env "\"$ORTHANC_PASSWORD\""
  setenv CDSS_API_KEY backend/.env "\"$CDSS_API_KEY\""
  setenv EMR_HL7_TLS backend/.env true
  setenv EMR_HL7_TLS_CA backend/.env "\"$root/certs/ca.crt\""
  setenv EMR_HL7_TLS_CERT backend/.env "\"$root/certs/medilink-client.crt\""
  setenv EMR_HL7_TLS_KEY backend/.env "\"$root/certs/medilink-client.key\""
  # An empty value left by an older .env would disable Orthanc sign-in.
  sed -i "s|^ORTHANC_USERNAME=\"\"$|ORTHANC_USERNAME=\"$ORTHANC_USERNAME\"|; s|^ORTHANC_PASSWORD=\"\"$|ORTHANC_PASSWORD=\"$ORTHANC_PASSWORD\"|" backend/.env
else
  echo "backend/.env not found: copy backend/.env.example first, then run this script again."
fi

echo
echo "Done. Sign-ins are in .env (keep it private):"
echo "  OHIF viewer   : $OHIF_USER / (OHIF_PASSWORD in .env)"
echo "  EMR console   : $EMR_CONSOLE_USER / (EMR_CONSOLE_PASSWORD in .env)"
echo "  Orthanc       : $ORTHANC_USERNAME / (ORTHANC_PASSWORD in .env)"
echo "Next: docker compose up -d --build, then restart the API."
