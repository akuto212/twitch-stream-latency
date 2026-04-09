# Twitch Stream Latency

Минимальное браузерное расширение для Twitch, которое показывает задержку до стримера:

- показывает текущую задержку стрима в заголовке чата;
- показывает текущий `playbackRate`, если Twitch ускоряет воспроизведение;
- по клику догоняет live-edge через `seekTo(currentPosition + ingestLatency)`.

## Стек

- `bun`
- `TypeScript`
- Chrome Extension Manifest V3

## Запуск

```bash
bun install
bun run build
```

После сборки загружайте папку `dist` как unpacked extension в Chromium-браузере.

## Как это работает

Расширение инжектит page-script в контекст страницы Twitch, читает React fiber-дерево страницы и достаёт внутренний `mediaPlayerInstance`. За счёт этого виджет может брать:

- `core.state.liveLatency`
- `core.state.ingestLatency`
- `video.playbackRate`
