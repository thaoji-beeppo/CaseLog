#!/bin/bash
# Cadangan: build APK tanpa Gradle (Linux / WSL Ubuntu). Cara utama lewat GitHub, lihat README.
# sudo apt install aapt apksigner zipalign android-sdk-platform-23 dalvik-exchange default-jdk zip
set -e
cd "$(dirname "$0")"
V=$(sed -n "s/^VERSION=//p" version.properties | tr -d "\r "); VN=$V.0; VC=$(( ${V%.*} * 1000000 + ${V#*.} * 1000 )); K=../CaseLog-kunci
JAR=/usr/lib/android-sdk/platforms/android-23/android.jar
M=app/src/main; O=$(mktemp -d); trap 'rm -rf "$O"' EXIT
sed 's|<manifest |<manifest package="com.septian.caselog" |' $M/AndroidManifest.xml > $O/AndroidManifest.xml
aapt2 compile --dir $M/res -o $O/res.zip
aapt2 link -o $O/base.apk -I $JAR --manifest $O/AndroidManifest.xml -A $M/assets \
  --min-sdk-version 26 --target-sdk-version 34 --version-code $VC --version-name $VN $O/res.zip
mkdir $O/cls
javac -nowarn --release 8 -cp $JAR -d $O/cls $M/java/com/septian/caselog/*.java
dalvik-exchange --dex --min-sdk-version=26 --output=$O/classes.dex $O/cls
(cd $O && zip -q base.apk classes.dex)
zipalign -f -p 4 $O/base.apk $O/aligned.apk
apksigner sign --ks $K/caselog.keystore --ks-pass file:$K/secret-CASELOG_KEY_PASSWORD.txt --out CaseLog-v$VN.apk $O/aligned.apk
rm -f CaseLog-v$VN.apk.idsig
apksigner verify --verbose CaseLog-v$VN.apk | head -4
