---
name: reverse-engineering
description: Reverse engineer binaries, APKs, JARs, .NET assemblies, and obfuscated code. Use when the user mentions reverse engineering, decompile, disassemble, APK, smali, radare2, ghidra, DLL, EXE analysis, .class files, or needs to understand compiled/obfuscated code.
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: reverse-engineering
description: >-
  Reverse engineer binaries, APKs, JARs, .NET assemblies, and obfuscated code.
  Use when the user mentions reverse engineering, decompile, disassemble, APK,
  smali, radare2, ghidra, DLL, EXE analysis, .class files, or needs to understand
  compiled/obfuscated code.
---

# Reverse Engineering

## Quick Start

Identify target type → select tool → extract logic/secrets.

## Tool Selection

| Target | Primary Tool | Command |
|---|---|---|
| APK (Android) | apktool + jadx | `java -jar tools/apktool/apktool.jar d app.apk -o out/` |
| EXE/DLL (.NET) | dnSpy / ILSpy | `tools/dnSpy/dnSpy.exe target.exe` |
| EXE/DLL (native) | Ghidra / radare2 | `tools/radare2/r2blob.static.exe -A target.exe` |
| JAR (Java) | jadx / cfr | `jadx -d out/ target.jar` |
| JS (obfuscated) | de4js / manual | AST deobfuscation, beautify + rename |
| Python (.pyc) | uncompyle6 / decompyle3 | `decompyle3 target.pyc > source.py` |
| WASM | wasm2wat / Ghidra | `wasm2wat target.wasm -o target.wat` |

## APK Workflow

```bash
# 1. Decompile
java -jar tools/apktool/apktool.jar d app.apk -o apk_out/

# 2. Search secrets
rg -i "api.key\|secret\|token\|password\|firebase" apk_out/

# 3. Check AndroidManifest
# Look for: exported activities, debug=true, allowBackup, custom schemes

# 4. Smali analysis — find auth/crypto logic
rg -l "Ljavax/crypto\|MessageDigest\|SecretKey" apk_out/smali/

# 5. Network config
# Check: apk_out/res/xml/network_security_config.xml
# Cleartext traffic? Certificate pinning?

# 6. Frida hook (runtime)
objection -g com.target.app explore
# android hooking watch class com.target.app.AuthManager
```

## .NET Workflow

```bash
# 1. Decompile with dnSpy or ILSpy
tools/dnSpy/dnSpy.exe target.exe

# 2. Search for hardcoded secrets
rg -i "connectionstring\|apikey\|secret\|password" decompiled/

# 3. Check for known vulnerable patterns
# - Insecure deserialization (BinaryFormatter, JavaScriptSerializer)
# - SQL string concatenation
# - Hardcoded crypto keys
# - Debug endpoints left enabled
```

## Native Binary (Ghidra/r2)

```bash
# radare2 quick analysis
tools/radare2/r2blob.static.exe -A target.exe
# afl          — list functions
# axt @sym.xxx — xrefs to function
# pdf @main    — disassemble main
# iz           — strings
# /R password  — search for pattern

# Ghidra (GUI — better for large binaries)
tools/ghidra/ghidra_12.1.2_PUBLIC/ghidraRun.bat
# Auto-analysis → decompiler → rename/retype
```

## JS Deobfuscation

```
1. Beautify (prettier/js-beautify)
2. Identify obfuscator (obfuscator.io, javascript-obfuscator, webpack)
3. If webpack: extract chunk map, find module IDs
4. Rename variables by usage context
5. Search for: fetch/XHR calls, API endpoints, auth headers, keys
6. Check source maps: target.js.map (sometimes left in prod)
```

## Secret Patterns to Hunt

| Pattern | Where |
|---|---|
| API keys | strings, config files, SharedPreferences |
| HMAC/signing secrets | crypto classes, JWT signing |
| OAuth client_secret | auth modules, hardcoded in bundles |
| Firebase config | google-services.json, env vars |
| Certificate pins | network config, SSL setup |
| Debug flags | BuildConfig, preprocessor defines |
| Internal URLs | staging/dev endpoints left in prod |

## Integration

```bash
# APK quick secrets scan
py -3.12 pentagi.py re --apk app.apk --secrets
# Binary quick strings
py -3.12 pentagi.py re --binary target.exe --strings --filter "password\|key\|token"
```
