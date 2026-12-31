#!/usr/bin/env python3
"""Prueba 1 min en PC casa: localizar IP por MAC en router/DHCP y probar CoAP.
Uso: pip install aioairctrl && aioairctrl -H <IP> status --json
Si no responde: AC0650 puede ser cloud-only/FUSION; vía Air+ cloud MQTT no oficial.
No guardar credenciales en repo/chat.
"""
import sys
print(__doc__)
print("MAC conocida: e4:bc:96:19:9a:3f  Modelo: AC0650/10")
