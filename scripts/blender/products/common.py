"""Shared constants for the product model modules."""
import math

TAU = 2 * math.pi

# Windows system fonts (only used to rasterise ORIGINAL label art into PNG textures)
IMPACT = 'impact.ttf'
BLACK = 'ariblk.ttf'
BAHN = 'bahnschrift.ttf'
ARIALB = 'arialbd.ttf'
GEORGIA_B = 'georgiab.ttf'
GARA_B = 'GARABD.TTF'
PAPYRUS = 'PAPYRUS.TTF'
INKFREE = 'Inkfree.ttf'
CONSOLAB = 'consolab.ttf'
SEGBLK = 'seguibl.ttf'
PRISTINA = 'PRISTINA.TTF'
CENTURY = 'CENTURY.TTF'
COMICB = 'comicbd.ttf'
TREBUC_B = 'trebucbd.ttf'
SEGPRB = 'segoeprb.ttf'


def chain(*chunks):
    out = []
    for c in chunks:
        out.extend(c)
    return out
