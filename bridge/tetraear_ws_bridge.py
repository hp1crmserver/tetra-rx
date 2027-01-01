#!/usr/bin/env python3
"""
Puente WebSocket local entre hp1crmserver/TetraEar-pa y TETRA RX Dashboard.

Requisitos en tu equipo local:
  git clone https://github.com/hp1crmserver/TetraEar-pa.git
  pip install -r TetraEar-pa/requirements.txt
  pip install websockets

Uso:
  python bridge/tetraear_ws_bridge.py --tetraear-dir ./TetraEar-pa --host 127.0.0.1 --port 8765

Luego en la interfaz web TETRA RX:
  1. Selecciona el modo "rtl_tcp / WS"
  2. Conecta a ws://127.0.0.1:8765
  3. El puente enviará espectro FFT, constelación π/4-DQPSK, tramas TetraEar-pa,
     ranuras TDMA, llamadas CMCE/SDS/LIP y audio ACELP decodificado en trama binaria PCM1.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import struct
import sys
import time
from pathlib import Path
from typing import Any

import numpy as np


def _import_tetraear(tetraear_dir: Path) -> dict[str, Any]:
    resolved = tetraear_dir.resolve()
    if str(resolved) not in sys.path:
        sys.path.insert(0, str(resolved))

    from tetraear.audio.voice import VoiceProcessor
    from tetraear.core.decoder import TetraDecoder
    from tetraear.core.location import LocationParser
    from tetraear.core.mcc_mnc import get_country_from_mcc
    from tetraear.signal.capture import RTLCapture
    from tetraear.signal.processor import SignalProcessor

    return {
        "RTLCapture": RTLCapture,
        "SignalProcessor": SignalProcessor,
        "TetraDecoder": TetraDecoder,
        "VoiceProcessor": VoiceProcessor,
        "LocationParser": LocationParser,
        "get_country_from_mcc": get_country_from_mcc,
    }


def _compute_spectrum_bins(samples: np.ndarray, num_bins: int = 256) -> tuple[list[float], float, float, int]:
    fft_n = 1024
    if len(samples) < fft_n:
        return ([-118.0] * num_bins, -118.0, -118.0, 0)
    win = np.hanning(fft_n)
    spec = np.fft.fftshift(np.fft.fft(samples[:fft_n] * win))
    mag = np.abs(spec) / fft_n
    dbm = np.clip(20.0 * np.log10(np.maximum(mag, 1e-5)) - 22.0, -120.0, -30.0)

    peak_idx = int(np.argmax(dbm))
    bins: list[float] = []
    for b in range(num_bins):
        s = int((b / num_bins) * fft_n)
        e = max(s + 1, int(((b + 1) / num_bins) * fft_n))
        bins.append(round(float(np.max(dbm[s:e])), 2))

    sorted_bins = sorted(bins)
    floor_dbm = sorted_bins[len(sorted_bins) // 4]
    peak_dbm = sorted_bins[-1]
    return bins, peak_dbm, floor_dbm, peak_idx


def _pack_pcm1(pcm_float: np.ndarray, sample_rate: int = 8000) -> bytes:
    clipped = np.clip(pcm_float, -1.0, 1.0)
    pcm16 = (clipped * 32767.0).astype("<i2")
    header = b"PCM1" + struct.pack("<I", sample_rate)
    return header + pcm16.tobytes()


async def run_bridge(args: argparse.Namespace) -> None:
    try:
        import websockets
    except ImportError as exc:
        raise SystemExit("Falta el paquete 'websockets'. Instala con: pip install websockets") from exc

    te = _import_tetraear(Path(args.tetraear_dir))
    RTLCapture = te["RTLCapture"]
    SignalProcessor = te["SignalProcessor"]
    TetraDecoder = te["TetraDecoder"]
    VoiceProcessor = te["VoiceProcessor"]
    LocationParser = te["LocationParser"]
    get_country_from_mcc = te["get_country_from_mcc"]

    state: dict[str, Any] = {
        "freq_hz": int(args.frequency * 1e6),
        "sample_rate": int(args.sample_rate),
        "gain": "auto" if args.gain < 0 else float(args.gain),
        "ppm": 0,
        "reconfigure": True,
    }

    clients: set[Any] = set()
    rtl = None
    processor = SignalProcessor(sample_rate=state["sample_rate"])
    decoder = TetraDecoder(auto_decrypt=False)
    voice = VoiceProcessor()

    stats = {
        "burstsSynced": 0,
        "crcPass": 0,
        "crcFail": 0,
        "clearFrames": 0,
        "encryptedFrames": 0,
        "sdsCount": 0,
        "lipCount": 0,
        "voiceFrames": 0,
    }
    slots = [
        {
            "slot": i + 1,
            "role": "IDLE",
            "active": False,
            "isEmergency": False,
            "ssi": None,
            "gssi": None,
            "groupName": None,
            "encryption": None,
            "burstsCount": 0,
            "snrDb": None,
            "powerDbm": None,
            "durationSec": 0,
            "startedAt": None,
        }
        for i in range(4)
    ]

    async def broadcast_text(payload: dict[str, Any]) -> None:
        if not clients:
            return
        raw = json.dumps(payload, ensure_ascii=False)
        await asyncio.gather(*(c.send(raw) for c in list(clients)), return_exceptions=True)

    async def broadcast_bytes(data: bytes) -> None:
        if not clients:
            return
        await asyncio.gather(*(c.send(data) for c in list(clients)), return_exceptions=True)

    async def ws_handler(websocket: Any) -> None:
        clients.add(websocket)
        print(f"[TetraEar Bridge] Cliente conectado ({len(clients)} activos)")
        try:
            async for message in websocket:
                if isinstance(message, str):
                    try:
                        cmd = json.loads(message)
                    except Exception:
                        continue
                    ctype = cmd.get("cmd")
                    if ctype == "configure":
                        if cmd.get("frequencyHz"):
                            state["freq_hz"] = int(cmd["frequencyHz"])
                        if cmd.get("sampleRateHz"):
                            state["sample_rate"] = int(cmd["sampleRateHz"])
                        if cmd.get("agc"):
                            state["gain"] = "auto"
                        elif cmd.get("gainDb") is not None:
                            state["gain"] = float(cmd["gainDb"])
                        if cmd.get("ppmError") is not None:
                            state["ppm"] = int(round(float(cmd["ppmError"])))
                        if "biasT" in cmd:
                            state["bias_t"] = bool(cmd.get("biasT"))
                        state["reconfigure"] = True
                    elif ctype == "tune" and cmd.get("frequencyHz"):
                        state["freq_hz"] = int(cmd["frequencyHz"])
                        state["reconfigure"] = True
        finally:
            clients.discard(websocket)
            print(f"[TetraEar Bridge] Cliente desconectado ({len(clients)} activos)")

    async def capture_loop() -> None:
        nonlocal rtl, processor
        loop = asyncio.get_running_loop()
        frame_seq = 0

        while True:
            if rtl is None:
                rtl = RTLCapture(
                    frequency=state["freq_hz"],
                    sample_rate=state["sample_rate"],
                    gain=state["gain"],
                )
                if not rtl.open():
                    print("[TetraEar Bridge] Esperando RTL-SDR disponible...")
                    rtl = None
                    await asyncio.sleep(2.0)
                    continue
                if state["ppm"] != 0 and getattr(rtl, "sdr", None) is not None:
                    try:
                        rtl.sdr.freq_correction = state["ppm"]
                    except Exception:
                        pass
                processor = SignalProcessor(sample_rate=rtl.sample_rate)
                state["reconfigure"] = False

            if state["reconfigure"] and rtl and getattr(rtl, "sdr", None) is not None:
                try:
                    if getattr(rtl, "frequency", None) != state["freq_hz"]:
                        rtl.set_frequency(state["freq_hz"])
                    if getattr(rtl, "sample_rate", None) != state["sample_rate"]:
                        rtl.sdr.sample_rate = state["sample_rate"]
                        rtl.sample_rate = state["sample_rate"]
                        processor = SignalProcessor(sample_rate=state["sample_rate"])
                    rtl.sdr.gain = state["gain"]
                    if state["ppm"] != 0:
                        rtl.sdr.freq_correction = state["ppm"]
                    if state.get("bias_t") is not None and hasattr(rtl.sdr, "set_bias_tee"):
                        rtl.sdr.set_bias_tee(bool(state["bias_t"]))
                except Exception as exc:
                    print(f"[TetraEar Bridge] Error reconfigurando SDR: {exc}")
                state["reconfigure"] = False

            if not clients:
                await asyncio.sleep(0.15)
                continue

            try:
                iq = await loop.run_in_executor(None, rtl.read_samples, 131072)
            except Exception as exc:
                print(f"[TetraEar Bridge] Error de lectura RTL-SDR: {exc}")
                try:
                    rtl.close()
                except Exception:
                    pass
                rtl = None
                await asyncio.sleep(1.0)
                continue

            if iq is None or len(iq) < 2048:
                await asyncio.sleep(0.05)
                continue

            bins, peak_dbm, floor_dbm, peak_idx = _compute_spectrum_bins(iq, 256)
            snr_db = max(0.0, peak_dbm - floor_dbm)
            afc_hz = int(((peak_idx - 512) / 1024.0) * processor.sample_rate)

            symbols = processor.process(iq, freq_offset=afc_hz if abs(afc_hz) < 12000 else 0)
            frames = decoder.decode(symbols, confidences=getattr(processor, "symbol_confidence", None))

            const_pts = []
            if processor.symbols is not None and len(processor.symbols) > 0:
                step = max(1, len(processor.symbols) // 96)
                for s in processor.symbols[::step][:96]:
                    const_pts.append(
                        {
                            "i": float(np.clip(np.real(s), -1.0, 1.0)),
                            "q": float(np.clip(np.imag(s), -1.0, 1.0)),
                        }
                    )

            await broadcast_text({"type": "spectrum", "bins": bins})
            if const_pts:
                await broadcast_text({"type": "constellation", "points": const_pts})

            mcc = getattr(decoder.lower_mac, "mcc", None)
            mnc = getattr(decoder.lower_mac, "mnc", None)
            cc = getattr(decoder.lower_mac, "colour_code", None)
            country = get_country_from_mcc(str(mcc)) if mcc is not None else None

            out_frames = []
            for idx, fr in enumerate(frames or []):
                frame_seq += 1
                stats["burstsSynced"] += 1
                crc_ok = bool(fr.get("crc_ok", False))
                if crc_ok:
                    stats["crcPass"] += 1
                else:
                    stats["crcFail"] += 1

                is_enc = bool(fr.get("encrypted", False))
                if is_enc:
                    stats["encryptedFrames"] += 1
                else:
                    stats["clearFrames"] += 1

                sds_msg = fr.get("sds_message") or fr.get("decoded_text")
                if sds_msg:
                    stats["sdsCount"] += 1

                lip_info = LocationParser.extract_location_from_frame(fr)
                if lip_info:
                    stats["lipCount"] += 1

                if fr.get("has_voice") and fr.get("codec_input") and voice.working:
                    stats["voiceFrames"] += 1
                    pcm = voice.decode_frame(fr["codec_input"])
                    if pcm is not None and len(pcm) > 0:
                        await broadcast_bytes(_pack_pcm1(pcm, 8000))

                call_meta = fr.get("call_metadata") or {}
                mac_pdu = fr.get("mac_pdu") or {}
                slot_idx = idx % 4
                slots[slot_idx]["burstsCount"] += 1
                slots[slot_idx]["active"] = True
                slots[slot_idx]["powerDbm"] = round(peak_dbm, 1)
                slots[slot_idx]["snrDb"] = round(snr_db, 1)
                slots[slot_idx]["role"] = "TCH/F" if fr.get("has_voice") else ("MCCH" if fr.get("type_name") == "SB1" else "SCH")
                slots[slot_idx]["encryption"] = fr.get("encryption_algorithm") if is_enc else "En claro"
                slots[slot_idx]["ssi"] = call_meta.get("source_ssi") or mac_pdu.get("address") or slots[slot_idx]["ssi"]
                slots[slot_idx]["gssi"] = call_meta.get("talkgroup_id") or slots[slot_idx]["gssi"]

                now_ms = int(time.time() * 1000)
                out_frames.append(
                    {
                        "id": f"tepy-{now_ms}-{frame_seq}",
                        "timestamp": now_ms,
                        "blockType": fr.get("type_name") if fr.get("type_name") in ("SB1", "SB2", "NDB", "SCH_F", "BBK") else "NDB",
                        "crcOk": crc_ok,
                        "scramblingCode": int(fr.get("scrambling_code") or 0),
                        "mcc": mcc,
                        "mnc": mnc,
                        "countryLabel": country or None,
                        "colorCode": cc,
                        "dlUsage": (fr.get("additional_info") or {}).get("dl_usage"),
                        "isTraffic": bool(fr.get("has_voice")),
                        "macType": mac_pdu.get("type"),
                        "address": mac_pdu.get("address"),
                        "encrypted": is_enc,
                        "encryptionAlgorithm": fr.get("encryption_algorithm") if is_enc else "En claro",
                        "sdsMessage": sds_msg,
                        "lipFormatted": lip_info.get("formatted") if lip_info else None,
                        "lipLat": lip_info.get("latitude") if lip_info else None,
                        "lipLon": lip_info.get("longitude") if lip_info else None,
                        "callType": call_meta.get("call_type"),
                        "sourceSsi": call_meta.get("source_ssi"),
                        "destSsi": call_meta.get("dest_ssi"),
                        "talkgroupId": call_meta.get("talkgroup_id"),
                    }
                )

                if call_meta or sds_msg or lip_info:
                    prio = int(call_meta.get("priority") or 3)
                    is_emg = prio >= 15
                    await broadcast_text(
                        {
                            "type": "call",
                            "record": {
                                "id": f"call-{now_ms}-{frame_seq}",
                                "timestamp": now_ms,
                                "type": "emergency" if is_emg else ("sds" if (sds_msg or lip_info) else "group"),
                                "priority": prio,
                                "ssi": call_meta.get("source_ssi") or mac_pdu.get("address") or 0,
                                "gssi": call_meta.get("talkgroup_id") or 0,
                                "groupName": lip_info.get("type") if lip_info else (call_meta.get("call_type") or "Grupo TETRA"),
                                "callerLabel": f"SSI {call_meta.get('source_ssi') or mac_pdu.get('address') or '—'}",
                                "frequencyMHz": round(state["freq_hz"] / 1e6, 4),
                                "timeslot": slot_idx + 1,
                                "durationSec": 1,
                                "rssiDbm": round(peak_dbm, 1),
                                "snrDb": round(snr_db, 1),
                                "berPercent": 0.0,
                                "encryption": "TEA1" if is_enc else "En claro",
                                "mcc": mcc or 0,
                                "mnc": mnc or 0,
                                "la": 0,
                                "colorCode": cc or 0,
                                "sdsMessage": sds_msg or (lip_info.get("formatted") if lip_info else None),
                                "status": "active",
                            },
                        }
                    )

            total_crc = stats["crcPass"] + stats["crcFail"]
            crc_rate = round((stats["crcPass"] / total_crc) * 100.0, 1) if total_crc > 0 else None

            await broadcast_text(
                {
                    "type": "metrics",
                    "data": {
                        "locked": snr_db >= 10.0 or stats["crcPass"] > 0,
                        "rssiDbm": round(peak_dbm, 1),
                        "noiseFloorDbm": round(floor_dbm, 1),
                        "snrDb": round(snr_db, 1),
                        "afcHz": afc_hz,
                        "mcc": mcc,
                        "mnc": mnc,
                        "colorCode": cc,
                        "countryLabel": country or None,
                        "crcRatePercent": crc_rate,
                        "carrierLabel": "Puente TetraEar-pa",
                        "carrierService": f"{'ACELP OK' if voice.working else 'Sin codec ACELP'} · {(processor.sample_rate/1e6):.2f} MSPS",
                    },
                }
            )
            if out_frames:
                await broadcast_text({"type": "frames", "frames": out_frames})
                await broadcast_text({"type": "timeslots", "slots": slots})
                await broadcast_text({"type": "stats", "data": stats})

            await asyncio.sleep(0.05)

    async with websockets.serve(ws_handler, args.host, args.port, max_size=4 * 1024 * 1024):
        print(f"[TetraEar Bridge] Escuchando en ws://{args.host}:{args.port}")
        await capture_loop()


def main() -> None:
    parser = argparse.ArgumentParser(description="Puente WebSocket local para TetraEar-pa")
    parser.add_argument("--tetraear-dir", default="./TetraEar-pa", help="Ruta al repositorio clonado TetraEar-pa")
    parser.add_argument("--host", default="127.0.0.1", help="Host de escucha WebSocket")
    parser.add_argument("--port", type=int, default=8765, help="Puerto WebSocket")
    parser.add_argument("-f", "--frequency", type=float, default=390.0, help="Frecuencia inicial en MHz")
    parser.add_argument("-s", "--sample-rate", type=int, default=2048000, help="Frecuencia de muestreo RTL-SDR (Hz)")
    parser.add_argument("-g", "--gain", type=float, default=-1.0, help="Ganancia en dB (-1 = AGC)")
    args = parser.parse_args()
    asyncio.run(run_bridge(args))


if __name__ == "__main__":
    main()
