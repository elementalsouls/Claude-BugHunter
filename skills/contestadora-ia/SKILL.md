---
name: contestadora-ia
description: AI-powered call answering app. Use when the user mentions contestadora, auto-responder, filtrar llamadas, call filtering, AI phone assistant, responder llamadas automaticamente, or wants to build a call management app with AI.
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: contestadora-ia
description: AI-powered call answering app. Use when the user mentions contestadora, auto-responder, filtrar llamadas, call filtering, AI phone assistant, responder llamadas automaticamente, or wants to build a call management app with AI.
---

# AI Contestadora - App Móvil

App en React Native (Expo) que se conecta con un servidor AI para filtrar y gestionar llamadas telefónicas.

## Qué hace

- Muestra el historial de llamadas filtradas por la IA
- Sincroniza tus contactos con el servidor automáticamente
- Permite llamar o enviar WhatsApp desde el detalle de cada llamada
- Configuración del servidor, filtros y mensaje de la IA

## Requisitos

- Node.js v18 o superior
- Expo CLI
- EAS CLI (para builds)

## Instalación Rápida

### 1. Instalar Node.js y Expo CLI

```bash
# Instalar Node.js desde https://nodejs.org (versión 18 o superior)

# Instalar Expo CLI y EAS CLI globalmente
npm install -g expo-cli eas-cli
```

### 2. Clonar el repositorio

```bash
git clone https://github.com/CESARALBERTO24/Contestadora-con-IA.git
cd Contestadora-con-IA
```

### 3. Instalar dependencias

```bash
cd contestadora-app
npm install
```

### 4. Configurar el servidor

Configura la conexión con tu servidor de IA en la app.

## Arquitectura del Proyecto

```
contestadora-app/
├── src/
│   ├── components/     # Componentes React Native
│   ├── screens/        # Pantallas de la app
│   ├── services/       # Conexión con servidor AI
│   └── utils/          # Utilidades
├── app.json            # Configuración Expo
└── package.json        # Dependencias
```

## Funcionalidades Principales

| Función | Descripción |
|---------|-------------|
| Historial de llamadas | Lista de llamadas filtradas por la IA |
| Sincronización de contactos | Sincroniza automáticamente con el servidor |
| Integración WhatsApp | Envía mensajes desde el detalle de llamada |
| Configuración de filtros | Personaliza qué llamadas filtrar |
| Mensaje de IA | Configura el mensaje que responde la IA |

## Desarrollo

```bash
# Iniciar servidor de desarrollo
npx expo start

# Ejecutar en Android
npx expo run:android

# Ejecutar en iOS
npx expo run:ios
```

## Build para Producción

```bash
# Build Android APK
eas build --platform android --profile preview

# Build iOS
eas build --platform ios --profile preview
```

## Notas

> ⚠️ **Estado del Repositorio**: El repositorio original está en desarrollo temprano y puede no contener todo el código fuente aún. Verifica las actualizaciones en: https://github.com/CESARALBERTO24/Contestadora-con-IA

## Enlaces

- Repositorio: https://github.com/CESARALBERTO24/Contestadora-con-IA
- Expo: https://expo.dev
- React Native: https://reactnative.dev
