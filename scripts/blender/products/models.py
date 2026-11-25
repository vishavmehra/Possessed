"""Registry of the twelve original Demo Crypt products (slug -> label/build functions + camera)."""
import models_a as A
import models_b as B

REGISTRY = {
    'sauce-boss': {'labels': A.labels_sauce_boss, 'build': A.build_sauce_boss, 'az': 0, 'el': 7},
    'zap-can': {'labels': A.labels_zap_can, 'build': A.build_zap_can, 'az': 0, 'el': 6},
    'grandpa-mug': {'labels': A.labels_grandpa_mug, 'build': A.build_grandpa_mug, 'az': 0, 'el': 12},
    'maison-spectre': {'labels': A.labels_perfume, 'build': A.build_perfume, 'az': 16, 'el': 6},
    'dhamaka-cooker': {'labels': A.labels_cooker, 'build': A.build_cooker, 'az': 11, 'el': 8, 'env': 1.35},
    'telebrick-phone': {'labels': A.labels_phone, 'build': A.build_phone, 'az': 14, 'el': 8},
    'gravehopper-sneaker': {'labels': None, 'build': B.build_sneaker, 'az': 14, 'el': 9},
    'moonwell-pot': {'labels': B.labels_pot, 'build': B.build_pot, 'az': 0, 'el': 8},
    'gloomies-snack': {'labels': B.labels_snack, 'build': B.build_snack, 'az': 8, 'el': 4},
    'dimly-lamp': {'labels': B.labels_lamp, 'build': B.build_lamp, 'az': 0, 'el': 9},
    'captain-grudge': {'labels': B.labels_pirate, 'build': B.build_pirate, 'az': 0, 'el': 7},
    'stuckup-memo': {'labels': B.labels_memo, 'build': B.build_memo, 'az': 24, 'el': 10},
}
