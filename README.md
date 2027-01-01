# TETRA RX v1.0.0

Dashboard web decodificador y monitor de señales de radio **TETRA** (ETSI EN 300 392-2) diseñado para trabajar desde cero con fuentes reales **RTL-SDR**, sin datos precargados ni simulaciones, con persistencia automática de la última sesión y enrutamiento de audio decodificado hacia cualquier salida física o virtual de Windows.

> **Descripción corta para GitHub:**  
> Dashboard web v1.0 para recepción y análisis de radio TETRA con RTL-SDR (WebUSB/WebSocket/I/Q), demodulación π/4-DQPSK, espectro FFT en tiempo real, detección completa de salidas de audio físicas y virtuales de Windows y registro CSV.

## Novedades de la versión 1.0.0

- **Inicio limpio desde cero:** sin memorias precargadas, sin URLs por defecto, sin valores de prueba en calculadoras y sin historial ni alertas iniciales.
- **Guardado automático de sesión y ajustes:** conserva la última vista activa, frecuencia, paso, span, umbral squelch, volumen, silencio, audio decodificado, salida de audio seleccionada, parámetros RTL-SDR, configuración y resultados del escáner, memorias creadas por el usuario, llamadas registradas y tema claro/oscuro en `localStorage`, con botón de **Restablecer sesión** en el pie de página.
- **Favicon SVG integrado:** icono vectorial compatible con cualquier ruta base (`%BASE_URL%favicon.svg`).
- **Demodulación TETRA y audio decodificado real:**
  - Discriminador diferencial de fase en cuadratura (`π/4-DQPSK`) con cálculo real de **RSSI**, **SNR**, **AFC (Hz)**, **EVM (%)**, error de fase y de-énfasis opcional sobre flujos I/Q reales (`WebUSB`, `WebSocket` binario `.cu8` y archivos `.cu8/.iq/.raw`).
  - Recepción directa de audio **PCM decodificado** por WebSocket (tramas binarias con cabecera `PCM1` o mensajes JSON `{ "type": "audio", ... }`).
  - Enrutamiento filtrado en vivo para entrada de **Audio I/Q / discriminador** (`getUserMedia`).
  - Todo el audio decodificado se canaliza a través de un único pipeline Web Audio (`masterGain → analyser → MediaStreamAudioDestinationNode → <audio>` adjunto al DOM) para respetar el `setSinkId` seleccionado.
- **Detección completa de salidas de audio físicas y virtuales en Windows:**
  - Enumeración de todos los dispositivos `audiooutput` sin colapsar cables virtuales (`Realtek`, `USB`, `Bluetooth`, `HDMI/DP`, `VB-Audio Virtual Cable`, `Voicemeeter`, `Stereo Mix / Mezcla estéreo`, `OBS`, `Sonar`, `Dante`, `NDI`, `Wave Link`, `Krisp`, etc.).
  - Clasificación automática en **Física**, **USB**, **Bluetooth**, **HDMI / DP**, **Virtual**, **Comunicaciones** y **Predeterminada SO**.
  - Soporte del selector nativo `selectAudioOutput()` (Chrome/Edge 110+ en Windows) y botón de desbloqueo de nombres reales (`getUserMedia`) cuando el navegador los oculta.
  - Detección en caliente (`devicechange`) y restauración automática de la última salida seleccionada.

- **Motor TetraEar-pa integrado (`hp1crmserver/TetraEar-pa`):**
  - Port en TypeScript (`src/lib/tetraEarEngine.ts`) con recuperación de temporización a 18 kbaud, demodulación `π/4-DQPSK`, detección de secuencias de entrenamiento (`SYNC`, `NORM_1/2/3`), desaleatorización LFSR, desentrelazado, depuntuado RCPC, decodificador Viterbi de 16 estados y CRC-16 CCITT (`0x1D0F`).
  - Extracción en tiempo real de `BSCH/SB1` (**MCC**, **MNC**, **Código de color** y país), `AACH/BBK`, `NDB`, `SCH/F`, PDUs MAC/CMCE, mensajes de texto **SDS** (UTF-8 / Latin-1 / **GSM 7-bit**) y coordenadas GPS **LIP** (ETSI TS 100 392-18-1).
  - Puente Python opcional en `bridge/tetraear_ws_bridge.py` para conectar tu clon local de **TetraEar-pa** (RTL-SDR nativo + códec de voz **ACELP** `cdecoder`/`sdecoder`) enviando tramas y audio `PCM1` por WebSocket (`ws://127.0.0.1:8765`).

## Estructura del proyecto

```text
├── bridge/
│   ├── README.md                 # Guía del puente local TetraEar-pa
│   └── tetraear_ws_bridge.py     # Puente WebSocket para TetraEar-pa + ACELP
├── index.html                    # Entrada HTML, metadatos v1.0 y favicon
├── LICENSE                       # Licencia MIT
├── package.json                  # v1.0.0
├── public/
│   ├── .nojekyll                 # Desactiva Jekyll en GitHub Pages
│   └── favicon.svg               # Favicon vectorial TETRA RX
├── README.md
├── tsconfig.json
├── vite.config.ts                # Configuración Vite (base configurable para Pages)
└── src/
    ├── App.tsx                   # Orquestación, persistencia de sesión, RTL y audio
    ├── index.css                 # Tailwind v4 y variables de tema claro/oscuro
    ├── main.tsx
    ├── components/
    │   ├── AudioOutputPanel.tsx    # Salidas físicas/virtuales Windows y enrutamiento
    │   ├── CallLogTable.tsx        # Registro filtrable con import/export CSV
    │   ├── ConstellationCanvas.tsx # Constelación π/4-DQPSK + SNR/AFC/EVM
    │   ├── EmergencyBanner.tsx     # Alertas prioritarias de emergencia
    │   ├── ErrorBoundary.tsx       # Recuperación segura ante errores de render
    │   ├── RtlConnectionPanel.tsx  # Selector RTL-SDR (4 modos)
    │   ├── SpectrumCanvas.tsx      # Espectro RF y cascada FFT
    │   ├── TdmaTrafficPanel.tsx    # Monitor visual de 4 ranuras TDMA
    │   ├── TelemetryChart.tsx      # Histórico SNR / ocupación 60 s
    │   ├── TetraEarFramesPanel.tsx # Tramas MAC, SDS, LIP GPS y MCC/MNC
    │   ├── TetraToolsPanel.tsx     # Calculadora ETSI, escáner, conversores
    │   └── TunerPanel.tsx          # Sintonizador manual y memorias locales
    ├── lib/
    │   ├── audioEngine.ts          # Pipeline Web Audio, setSinkId, PCM y Windows audio
    │   ├── rtlSource.ts            # WebUSB, WebSocket/PCM1, Audio I/Q y demodulador π/4-DQPSK
    │   ├── tetraEarEngine.ts       # Motor Lower MAC, Viterbi, CMCE, SDS, LIP y MCC/MNC
    │   └── tetraEngine.ts          # Cálculos ETSI EN 300 392-2 y CSV
    └── types/
        └── tetra.ts                # Tipos TypeScript compartidos
```

## Requisitos

- **Node.js** 20 o superior (recomendado 22 LTS).
- **Navegador** compatible con `setSinkId`, `selectAudioOutput` y `WebUSB` (**Google Chrome**, **Microsoft Edge** o **Chromium**) servido por **HTTPS** o `localhost`.
- En **Windows** para acceso directo WebUSB al RTL2832U: instalar el driver **WinUSB** mediante **Zadig**.
- En **Linux** para WebUSB: configurar reglas `udev` para el VID/PID del dongle y liberar `dvb_usb_rtl28xxu`.

## Instalación y desarrollo local

```bash
git clone https://github.com/TU_USUARIO/tetra-rx-dashboard.git
cd tetra-rx-dashboard
npm install
npm run dev      # http://localhost:3000
npm run lint     # Verificación de tipos TypeScript
npm run build    # Compilación de producción en ./dist
npm run preview  # Previsualizar ./dist localmente
```

## Despliegue en GitHub Pages (Actions)

1. Sube este repositorio a GitHub.
2. En **Settings → Pages → Build and deployment**, selecciona **Source: GitHub Actions**.
3. Crea `.github/workflows/deploy.yml` directamente en GitHub (**Actions → New workflow → set up a workflow yourself**) con este contenido:

```yaml
name: Deploy to GitHub Pages

on:
  push:
    branches: ["main"]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: "pages"
  cancel-in-progress: false

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout
        uses: actions/checkout@v4

      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: "22"

      - name: Setup Pages
        id: pages
        uses: actions/configure-pages@v5

      - name: Install dependencies
        run: npm install

      - name: Type check
        run: npm run lint

      - name: Build
        env:
          NODE_ENV: production
          VITE_BASE_PATH: "${{ steps.pages.outputs.base_path }}"
        run: npm run build

      - name: Upload artifact
        uses: actions/upload-pages-artifact@v3
        with:
          path: ./dist

  deploy:
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    runs-on: ubuntu-latest
    needs: build
    steps:
      - name: Deploy to GitHub Pages
        id: deployment
        uses: actions/deploy-pages@v4
```

### Si la página en GitHub Pages sigue saliendo en blanco

1. **No uses `Deploy from a branch` ni el workflow `Static HTML`:** el `index.html` raíz apunta a `/src/main.tsx` (TypeScript/JSX), que el navegador no puede ejecutar sin compilar. Verifica que en **Settings → Pages → Build and deployment** esté seleccionado **Source: GitHub Actions** y que el workflow suba `path: ./dist`.
2. **Revisa el paso `Install dependencies` en Actions:** esta versión `1.0.0` corrige el conflicto de dependencias entre `vite@8` y `esbuild@0.25` (`ERESOLVE`) actualizando `esbuild` a `^0.28.0`.
3. **Ruta base en repositorios de proyecto o usuario:** `vite.config.ts` ahora normaliza automáticamente `VITE_BASE_PATH` (`""`, `"/"`, `"//"`, `"/mi-repo"`, `"/mi-repo/"`) para evitar rutas rotas como `//assets/...` o `/mi-repofavicon.svg`.

## Protocolo del puente WebSocket (`rtl_tcp` / decodificador TETRA)

El modo **rtl_tcp / WS** admite:

1. **Tramas binarias I/Q (`uint8` intercalado `.cu8`, mín. 1024 bytes):** calcula espectro FFT, AFC, EVM, constelación π/4-DQPSK y demodula audio en cuadratura hacia la salida seleccionada.
2. **Tramas binarias de audio PCM decodificado (`PCM1`):** cabecera ASCII `"PCM1"` (4 bytes) + `sampleRate` `uint32` little-endian (4 bytes) + muestras mono `Int16` little-endian.
3. **Tramas JSON:**
   - Espectro: `{ "type": "spectrum", "bins": [-110, -98, ...] }`
   - Métricas: `{ "type": "metrics", "data": { "locked": true, "rssiDbm": -68.2, "snrDb": 21.4, "berPercent": 0.12, "afcHz": -140, "evmPercent": 11.2, "mcc": 214, "mnc": 1024, "la": 42, "colorCode": 17, "encryption": "En claro" } }`
   - Ranuras TDMA: `{ "type": "timeslots", "slots": [ ... ] }`
   - Llamada / emergencia: `{ "type": "call", "record": { ... } }`
   - Constelación: `{ "type": "constellation", "points": [{ "i": 0.5, "q": 0.5 }] }`
   - Audio decodificado: `{ "type": "audio", "sampleRate": 8000, "pcm16Base64": "..." }` *(también acepta `pcm16` o `samples` en float32)*

> **Nota técnica:** El navegador realiza demodulación de fase/cuadratura (`π/4-DQPSK`), FFT, EVM, AFC y enrutamiento de audio PCM real. La decodificación completa de señalización de capa 2/MAC ETSI (`MCC/MNC/LA/SSI/GSSI/SDS`) y códec de voz **ACELP** requiere conectar un backend externo (por ejemplo, un puente basado en `osmo-tetra` / `tetra-rx`) mediante WebSocket.

## Aviso legal

Esta herramienta está destinada exclusivamente a fines educativos, de investigación de radiofrecuencia y monitorización autorizada. No incluye ni facilita capacidades de descifrado de comunicaciones protegidas (`TEA1`/`TEA2`/`TEA3`).

## Licencia

Distribuido bajo licencia [MIT](LICENSE).
