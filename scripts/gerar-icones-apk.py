"""Ícones e tela de abertura dos apps Android: do entregador (app-entregador, a partir de public/entregador-512.png)
ou do cliente (app-cliente, a partir de public/cliente-512.png).

    python scripts/gerar-icones-apk.py            (entregador)
    python scripts/gerar-icones-apk.py cliente
"""
import sys
from pathlib import Path

from PIL import Image

RAIZ = Path(__file__).resolve().parent.parent
APP = "cliente" if len(sys.argv) > 1 and sys.argv[1] == "cliente" else "entregador"
RES = RAIZ / f"app-{APP}" / "android" / "app" / "src" / "main" / "res"
FUNDO = (0x17, 0x13, 0x0E, 255)
icone = Image.open(RAIZ / "public" / f"{APP}-512.png").convert("RGBA")

DENSIDADES = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}
for nome, escala in DENSIDADES.items():
    pasta = RES / f"mipmap-{nome}"
    lado = round(48 * escala)
    legado = icone.resize((lado, lado), Image.LANCZOS)
    legado.save(pasta / "ic_launcher.png")
    legado.save(pasta / "ic_launcher_round.png")
    # Ícone adaptável: 108dp, com o desenho dentro da zona segura (66dp) para a máscara do Android não cortar.
    lado = round(108 * escala)
    frente = Image.new("RGBA", (lado, lado), (0, 0, 0, 0))
    miolo = round(lado * 0.64)
    frente.alpha_composite(icone.resize((miolo, miolo), Image.LANCZOS), ((lado - miolo) // 2,) * 2)
    frente.save(pasta / "ic_launcher_foreground.png")

# Tela de abertura (Android 11 ou anterior): fundo asfalto com o ícone no meio.
for splash in RES.glob("drawable*/splash.png"):
    largura, altura = Image.open(splash).size
    tela = Image.new("RGBA", (largura, altura), FUNDO)
    miolo = round(min(largura, altura) * 0.32)
    tela.alpha_composite(icone.resize((miolo, miolo), Image.LANCZOS), ((largura - miolo) // 2, (altura - miolo) // 2))
    tela.convert("RGB").save(splash)

(RES / "values" / "ic_launcher_background.xml").write_text(
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
    '    <color name="ic_launcher_background">#17130E</color>\n</resources>\n',
    encoding="utf-8",
)
print("Ícones e abertura do app Android gerados.")
