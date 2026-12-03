#!/usr/bin/env bash
set -euo pipefail

KEYSTORE_DIR="${HOME}/.focusflow-keys"
KEYSTORE_PATH="${KEYSTORE_DIR}/upload-keystore.jks"
KEY_ALIAS="${FOCUSFLOW_KEY_ALIAS:-focusflow-upload}"

mkdir -p "${KEYSTORE_DIR}"
chmod 700 "${KEYSTORE_DIR}"

if [[ -f "${KEYSTORE_PATH}" ]]; then
  echo "Keystore already exists at ${KEYSTORE_PATH}"
  echo "Refusing to overwrite an existing Play Store upload key."
  echo "To encode it for GitHub Secrets, run:"
  echo "  base64 -i \"${KEYSTORE_PATH}\" | tr -d '\\n' | pbcopy"
  exit 0
fi

if ! command -v keytool >/dev/null 2>&1; then
  echo "Error: keytool not found. Install Java (JDK 17 or 21) first."
  exit 1
fi

echo "Generating Google Play Store upload keystore at:"
echo "  ${KEYSTORE_PATH}"
echo "Alias: ${KEY_ALIAS}"
echo ""
echo "You will be prompted to enter a keystore password and your developer identity (CN, O, C)."
echo "IMPORTANT: Store the keystore file and passwords in a password manager. Never commit them to git."
echo ""

keytool -genkeypair -v \
  -keystore "${KEYSTORE_PATH}" \
  -storetype PKCS12 \
  -keyalg RSA \
  -keysize 2048 \
  -validity 10000 \
  -alias "${KEY_ALIAS}"

chmod 600 "${KEYSTORE_PATH}"

echo ""
echo "Keystore created successfully at ${KEYSTORE_PATH}"
echo ""
echo "Next steps:"
echo "1. Copy the base64 string to clipboard for GitHub Secret ANDROID_KEYSTORE_BASE64:"
echo "     base64 -i \"${KEYSTORE_PATH}\" | tr -d '\\n' | pbcopy"
echo "2. Add these 4 Repository Secrets on GitHub (Settings -> Secrets and variables -> Actions):"
echo "     ANDROID_KEYSTORE_BASE64   = (pasted base64 output)"
echo "     ANDROID_KEYSTORE_PASSWORD = (the keystore password you entered)"
echo "     ANDROID_KEY_ALIAS         = ${KEY_ALIAS}"
echo "     ANDROID_KEY_PASSWORD      = (the key password you entered)"
echo ""
echo "3. Or build a signed .aab locally:"
echo "     FOCUSFLOW_KEYSTORE_PATH=\"${KEYSTORE_PATH}\" \\"
echo "     FOCUSFLOW_KEYSTORE_PASSWORD=\"<password>\" \\"
echo "     FOCUSFLOW_KEY_ALIAS=\"${KEY_ALIAS}\" \\"
echo "     FOCUSFLOW_KEY_PASSWORD=\"<password>\" \\"
echo "     npm --prefix frontend run android:aab:release"
