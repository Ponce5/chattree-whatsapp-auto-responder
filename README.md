<div align="center">

<img src="banner.png" alt="WhatsApp Auto-Responder Banner" width="100%" />

<br />

<img src="icon.png" alt="WhatsApp Auto-Responder Icon" width="96" height="96" />

# WhatsApp Auto-Responder para Chattree

**Respuestas automáticas inteligentes para WhatsApp y WhatsApp Business impulsadas por la IA de Chattree, tu nota `systempromt`, memoria conversacional por contacto y tarjetas visuales nativas en Flutter.**

[![Versión](https://img.shields.io/badge/version-3.2.0-25D366?style=for-the-badge&logo=whatsapp&logoColor=white)](https://github.com/Ponce5/chattree-whatsapp-auto-responder/releases)
[![Chattree Plugin](https://img.shields.io/badge/Chattree-Plugin%20WASM-0F172A?style=for-the-badge&logo=webassembly&logoColor=25D366)](https://chattree.chat)
[![Android](https://img.shields.io/badge/Android-RemoteInput-3DDC84?style=for-the-badge&logo=android&logoColor=white)](#cómo-funciona)
[![Licencia](https://img.shields.io/badge/Licencia-MIT-blue?style=for-the-badge)](LICENSE)

[Instalación](#-instalación) •
[Características](#-características-principales) •
[Configuración de IA](#-configuración-del-prompt-nota-systempromt) •
[Comandos](#️-comandos-disponibles) •
[Arquitectura](#-arquitectura-y-flujo) •
[Compilación](#-compilación-y-desarrollo)

</div>

---

## ✨ Características Principales

| Capacidad | Descripción |
| :--- | :--- |
| 🤖 **Doble Modo: IA o Mensaje Predeterminado** | Elige entre responder con la **IA de Chattree** (usando tu nota `systempromt`) o enviar un **mensaje predeterminado fijo** personalizable al instante. |
| ⏰ **Horarios de Envío Configurables** | Actívalo **siempre (24/7)** o restríngelo a un horario específico (por ejemplo, de `10:00 AM` a `12:00 PM` o turnos nocturnos como `10:00 PM` a `7:00 AM`). |
| 📝 **Prompt vivo desde tus Notas** | Lee dinámicamente tu nota llamada **`systempromt`** (o `systemprompt`) en Chattree y la guarda en caché local para responder con tu tono, reglas y personalidad. |
| 🧠 **Memoria por Contacto** | Recuerda el historial reciente de conversación de forma independiente por cada contacto para mantener respuestas coherentes sin mezclar chats. |
| 🛡️ **Anti-Bucle & Deduplicación Confiable** | Confirma la deduplicación solo tras un envío exitoso y utiliza un buffer circular (`replied_ring`) para evitar duplicados sin saturar el límite de almacenamiento privado. |
| 📱 **WhatsApp & WhatsApp Business** | Aislamiento estricto: únicamente escucha notificaciones replicables de `com.whatsapp` y `com.whatsapp.w4b`, ignorando mensajes propios, resúmenes de grupo y notificaciones persistentes. |
| 🎨 **Tarjetas Visuales en Flutter** | Panel principal (`/autoreply`), ajustes de horarios/modo (`/autoreply config`) y estadísticas (`/autoreply stats`) con diseño limpio de título arriba e información debajo. |

---

## 📦 Instalación

### Opción 1: Desde el Marketplace de Chattree (Recomendado)
1. Abre **Chattree** en tu dispositivo Android.
2. Dirígete al **Marketplace de Plugins**.
3. Busca **WhatsApp Auto-Responder** y pulsa **Instalar**.
4. Concede el permiso de **Acceso a Notificaciones** cuando Chattree te lo solicite.

### Opción 2: Instalación manual (`.chattree-plugin`)
1. Descarga el archivo `com.autoreply.whatsapp-v3.2.0.chattree-plugin` desde la sección de [Releases](https://github.com/Ponce5/chattree-whatsapp-auto-responder/releases/latest).
2. En **Chattree**, ve a **Plugins → Importar plugin** y selecciona el archivo descargado.

---

## 🧠 Configuración del Prompt (Nota `systempromt`)

Para personalizar cómo responde la IA a tus contactos de WhatsApp:

1. Crea una nota en **Chattree** con el título exacto **`systempromt`** *(también se admite `systemprompt` como respaldo)*.
2. Escribe dentro las instrucciones de comportamiento, tono, horarios o información que quieras que use tu asistente. Por ejemplo:

```text
Eres el asistente personal de Víctor en WhatsApp.
Responde de forma amable, breve y natural en español.
Si alguien pregunta por disponibilidad, indica que estoy ocupado en este momento y que responderé más tarde.
No inventes citas ni precios.
```

> **Nota:** Si la nota aún no existe o la IA no logra responder tras el reintento automático, el plugin utiliza de forma segura el mensaje de respaldo `"No estoy en servicio"`.

---

## 🛠️ Comandos Disponibles

Puedes controlar el plugin en cualquier momento desde el chat de Chattree usando `/autoreply` (o sus alias `/wa-reply` y `/autoresponder`):

| Comando | Acción |
| :--- | :--- |
| `/autoreply` | Abre el **Panel Principal en Flutter** mostrando respuestas enviadas, modo activo, horario configurado, mensaje predeterminado, modelo IA, último contacto y estado. |
| `/autoreply config` | Abre la **Tarjeta de Configuración y Horarios** con botones rápidos para cambiar modo y horarios. |
| `/autoreply mode ai` | Cambia al modo **Responder con IA** (usando la nota `systempromt`). |
| `/autoreply mode preset` | Cambia al modo **Mensaje predeterminado** fijo (sin usar IA). |
| `/autoreply msg <texto>` | Personaliza el texto del **mensaje predeterminado** (ej. `/autoreply msg Estoy en reunión, te respondo pronto`). |
| `/autoreply horario siempre` | Configura el envío para estar **siempre activo (24/7)**. |
| `/autoreply horario <inicio> <fin>` | Restringe el envío (tanto IA como mensaje fijo) a un horario (ej. `/autoreply horario 10:00 12:00` o `/autoreply horario 10am 12pm`). |
| `/autoreply stats` | Muestra la **tarjeta de estadísticas** con total de envíos, contactos únicos atendidos y memoria registrada. |
| `/autoreply pause` / `resume` | Pausa o reactiva temporalmente las auto-respuestas. |
| `/autoreply test` | Fuerza una prueba sobre la notificación activa más reciente de WhatsApp en la barra de estado. |
| `/autoreply reset` / `clear` | Reinicia contadores de diagnóstico (`reset`) o limpia la memoria conversacional por contacto (`clear`). |

---

## 🔄 Arquitectura y Flujo

```mermaid
flowchart LR
    A["📩 Notificación WhatsApp / WA Business"] --> B["🔒 Filtro de Paquete & Anti-Bucle"]
    B --> C["📝 Lectura de nota systempromt + caché"]
    C --> D["🧠 Carga de memoria por contacto"]
    D --> E["🤖 IA de Chattree (maxTokens: 1024 + retry)"]
    E --> F["📤 Respuesta nativa vía Android RemoteInput"]
    F --> G["💾 Registro en replied_ring & Estadísticas"]
```

### 📱 Ciclo de Vida en Android

- **En Primer Plano (App abierta):** ✅ Responde instantáneamente.
- **En Segundo Plano (App minimizada):** ✅ Responde en tiempo real mientras el proceso de Chattree siga activo en memoria.
- **Con la App Cerrada (Proceso terminado):** ❌ No responde, ya que Android requiere que el motor Flutter / WASM de Chattree esté activo para despachar eventos de notificación al plugin.

---

## 🔐 Permisos y Capacidades Declaradas

El plugin ejecuta código **WebAssembly (WASM)** aislado con un presupuesto estricto de memoria y tiempo, declarando explícitamente solo las capacidades necesarias:

- `notifications.read`, `notifications.reply`, `notifications.query`, `notifications.action` *(restringido a `com.whatsapp` y `com.whatsapp.w4b`)*
- `chattree.notes.search`, `chattree.notes.read` *(para consultar `systempromt`)*
- `ai.context` *(para generar respuestas con el motor de IA de Chattree)*
- `storage.private` *(para memoria por contacto, caché de prompt, estadísticas y deduplicación)*
- `ui.components`, `ui.render` *(para tarjetas interactivas en Flutter)*

---

## 💻 Compilación y Desarrollo

Este plugin está escrito en **AssemblyScript** y compilado a **WebAssembly (`.wasm`)**.

```bash
# 1. Instalar dependencias
npm install

# 2. Compilar el módulo WASM y actualizar wasmSha256
npm run build

# 3. Empaquetar el archivo .chattree-plugin listo para distribuir
npm run package
```

---

## 📝 Changelog Reciente (`v3.2.0`)

- 🎨 **Nuevo diseño del Panel Flutter (`/autoreply`):** `Respuestas enviadas` en fila superior y el resto de campos (`Modo de respuesta`, `Horario de envío`, `Mensaje predeterminado`, `Modelo de IA`, `Último contacto`, `Última respuesta`, `Último estado`) con **título arriba e información debajo**.
- 🔀 **Doble modo configurable:** elige entre **Responder con IA** o **Mensaje predeterminado** personalizado (`/autoreply mode ai`, `/autoreply mode preset`, `/autoreply msg ...`).
- ⏰ **Horarios configurables:** envía respuestas **siempre (24/7)** o solo dentro de un rango horario configurable (`/autoreply horario 10:00 12:00`, `/autoreply horario 10am 12pm`, `/autoreply horario siempre`).
- ⚙️ **Panel `/autoreply config`:** tarjeta interactiva dedicada para ajustar modos y horarios con un toque.

---

## 📄 Licencia

Distribuido bajo la licencia **MIT**. Consulta el archivo [LICENSE](LICENSE) para más detalles.

<div align="center">
  <sub>Hecho con 💚 para el ecosistema <strong>Chattree</strong></sub>
</div>
