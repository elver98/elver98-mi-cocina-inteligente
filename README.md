# Mi Cocina Inteligente — versión 17 organizada

Aplicación web adaptable a computador y celular. Esta entrega conserva las funciones del proyecto v16 y corrige la carga de `.env` para que el servidor siempre lo lea desde la carpeta donde está `server.js`, aunque CMD se haya abierto desde otra ubicación.

## Funciones incluidas

- Registro, edición, búsqueda y eliminación de recetas.
- Identificador único visible por plato (`PL-0001`, etc.).
- Ingredientes, cantidades, unidades, porciones, tiempo, preparación, fotografía y enlace de video.
- Menú semanal de lunes a domingo con desayuno, almuerzo y cena.
- Listado de ingredientes por día/plato y marcado de lo que ya se tiene.
- Carga masiva desde Excel, descarga de plantilla y exportación de platos existentes.
- Actualización por ID o por nombre y tipo de comida para evitar duplicados.
- Respaldo JSON y restauración; historial local automático.
- Inicio de sesión y sincronización con Supabase según la configuración pública existente.
- Backend opcional para Google Sheets.
- Extracción asistida por Gemini para videos compatibles; TikTok puede requerir `yt-dlp`.

## 1. Requisitos

- Windows 10/11.
- Node.js LTS (incluye npm): https://nodejs.org/
- Para extracción desde TikTok: `yt-dlp` instalado y disponible en PATH.
- Para extracción con IA: una clave de Gemini.

## 2. Instalación y ejecución local

1. Descomprime el ZIP en una carpeta, por ejemplo `C:\Users\ELVER\Downloads\mi_cocina_inteligente`.
2. Abre esa carpeta en el Explorador.
3. Haz clic en la barra de dirección, escribe `cmd` y presiona Enter.
4. Ejecuta:

   ```cmd
   npm install
   ```
5. Crea el archivo `.env` copiando `.env.example`:
   - En CMD: `copy .env.example .env`
   - Abre `.env` con el Bloc de notas.
   - Pega tu clave después de `GEMINI_API_KEY=`.
6. Inicia la aplicación:

   ```cmd
   npm start
   ```
7. Abre http://localhost:3000 en Chrome o Edge.

**Importante:** el archivo `.env` debe estar junto a `server.js`. Esta versión lo busca en esa ubicación automáticamente; ya no depende de la carpeta actual de CMD. Nunca compartas el archivo `.env`.

## 3. Configurar Gemini para extraer recetas

1. Abre https://aistudio.google.com/apikey.
2. Crea una clave API.
3. En `.env`, completa:

   ```env
   GEMINI_API_KEY=PEGA_AQUI_TU_CLAVE
   ```
4. Guarda el archivo y reinicia el servidor con `Ctrl + C` y luego `npm start`.
5. En la consola debe aparecer `Gemini: configurado`.

La clave solo se utiliza en el servidor y no se debe poner en `public/` ni en archivos que se suban a GitHub.

Para TikTok, instala yt-dlp una sola vez desde PowerShell o CMD:

```cmd
winget install yt-dlp.yt-dlp
```

Si ya está instalado y falla:

```cmd
winget upgrade yt-dlp.yt-dlp
```

La extracción depende del acceso que permita la plataforma y del formato de video disponible; no todos los enlaces se pueden procesar.

## 4. Verificar la configuración

Con el servidor iniciado, abre:

http://localhost:3000/api/health

La respuesta indica `geminiConfigured: true` si la clave fue cargada. No muestra la clave.

También puedes comprobarla desde CMD, dentro de cualquier carpeta, usando la ruta del proyecto:

```cmd
cd C:\Users\ELVER\Downloads\mi_cocina_inteligente
node -e "require('dotenv').config({path:require('path').join(process.cwd(),'.env')});console.log('Gemini:',!!process.env.GEMINI_API_KEY)"
```

## 5. Google Sheets (opcional)

Para activar el almacenamiento de Google Sheets, configura en `.env` las variables `GOOGLE_SPREADSHEET_ID`, `GOOGLE_SERVICE_ACCOUNT_EMAIL` y `GOOGLE_PRIVATE_KEY`. Habilita Google Sheets API y comparte la hoja con la cuenta de servicio como Editor. En `GOOGLE_PRIVATE_KEY`, conserva los saltos de línea como `\\n`. No es necesario configurar Google Sheets para probar la aplicación en modo local.

## 6. Supabase

La aplicación conserva el archivo `public/supabase-config.js` de la versión recibida. La clave `sb_publishable` es una clave pública de cliente; el acceso debe estar protegido mediante RLS y políticas correctas en Supabase. Nunca pongas una clave `sb_secret` o `service_role` en el frontend.

## 7. Datos y respaldos

- En modo local, los datos se guardan en el almacenamiento del navegador de ese computador y perfil.
- No borres los datos del sitio ni cambies de navegador sin descargar primero un respaldo JSON.
- Para conservar una copia externa, usa **Descargar respaldo completo** periódicamente.
- Para compartir datos entre dispositivos, verifica que Supabase esté configurado y que las políticas de seguridad permitan únicamente el acceso autorizado.

## 8. Estructura del proyecto

```text
mi_cocina_inteligente/
├── .env.example
├── .gitignore
├── extraer.js
├── package.json
├── README.md
├── server.js
└── public/
    ├── app.js
    ├── extract.js
    ├── import.js
    ├── index.html
    ├── manifest.json
    ├── styles.css
    ├── supabase-config.js
    ├── sw.js
    └── vendor/
        └── exceljs.min.js
```

## Cambios de esta entrega (v17)

- Carga explícita de `.env` desde la carpeta del proyecto usando la ruta de `server.js`.
- Mensaje de inicio que informa si Gemini y Google Sheets están configurados, sin revelar secretos.
- Endpoint `/api/health` informa si Gemini está configurado.
- `.env.example` limpio, sin claves reales.
- `.gitignore` protege `.env`, dependencias y archivos temporales.
- Caché del service worker actualizada a v17.
- Script `npm run check` para validar sintaxis del servidor y del módulo de extracción.

## Solución rápida de errores

**“Falta GEMINI_API_KEY en el archivo .env”**
- Confirma que `.env` está junto a `server.js`.
- Verifica que la línea tenga el formato `GEMINI_API_KEY=tu_clave`, sin espacios antes del nombre.
- Guarda el archivo y reinicia `npm start`.
- La consola debe indicar `Gemini: configurado`.

**“yt-dlp no está instalado”**
- Instálalo con `winget install yt-dlp.yt-dlp`.
- Cierra y vuelve a abrir CMD para actualizar PATH.

**El puerto 3000 está ocupado**
- Cierra la otra ventana que esté ejecutando el servidor con `Ctrl + C`, o identifica el proceso con `netstat -ano | findstr :3000`.
