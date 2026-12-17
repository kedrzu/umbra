#!/bin/bash
# Odświeża indeks qmd vaulta: nowe i zmienione notatki (update) oraz ich wektory (embed).
# Cron Hermesa (--no-agent) co godzinę. Pusty stdout = brak powiadomienia; błąd wypisuje jedną linię.
set -u
QMD="$HOME/.bun/bin/qmd"
if ! "$QMD" update >/dev/null 2>&1; then
    echo "qmd update nie powiódł się: indeks vaulta nieaktualny (sprawdź: $QMD update)"
    exit 0
fi
"$QMD" embed >/dev/null 2>&1 || echo "qmd embed nie powiódł się (sprawdź: $QMD embed)"
