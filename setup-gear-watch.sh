#!/bin/bash
# Cotygodniowy przegląd używanego sprzętu (/gear-watch) - instalator harmonogramu.
# Ustawienia: scripts/gear-watch.env. Flagi i działanie jak w setup-morning-routine.sh:
#   ./setup-gear-watch.sh [--status | --dry-run | --uninstall]
ROUTINE=gear-watch exec "$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)/setup-morning-routine.sh" "$@"
