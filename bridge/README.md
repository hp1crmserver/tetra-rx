# Puente WebSocket local para TetraEar-pa

Este puente conecta tu instalación local de **[hp1crmserver/TetraEar-pa](https://github.com/hp1crmserver/TetraEar-pa)** (RTL-SDR nativo vía `librtlsdr` + decodificador MAC/protocolo + códec de voz **ACELP** `cdecoder`/`sdecoder`) con el dashboard web **TETRA RX** mediante WebSocket (`ws://127.0.0.1:8765`).

## Instalación y ejecución

```bash
git clone https://github.com/hp1crmserver/TetraEar-pa.git
pip install -r TetraEar-pa/requirements.txt
pip install websockets

python bridge/tetraear_ws_bridge.py --tetraear-dir ./TetraEar-pa --port 8765 -f 392.225
```

Luego en **TETRA RX**:
1. En **Conexión RTL-SDR**, elige **rtl_tcp / WS**.
2. Pulsa **Usar puente local TetraEar-pa (ws://127.0.0.1:8765)** y luego **Conectar por rtl_tcp / WS**.
3. Selecciona tu salida física o virtual en **Salida de audio** para escuchar el audio ACELP decodificado en tiempo real.
