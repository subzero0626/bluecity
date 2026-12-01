#!/bin/sh
# usage: sh team/log.sh <agent> <pct|idle> "<message>"
# agent: director | dev | design | test
d="$(cd "$(dirname "$0")" && pwd)"
printf '%s|%s|%s|%s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$1" "$2" "$3" >> "$d/status.log"
