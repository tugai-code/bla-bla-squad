# Публичный Windows-релиз

## Checklist

- [ ] Корневые `LICENSE` и `THIRD_PARTY_NOTICES.md` актуальны и содержат все необходимые уведомления.
- [ ] `npm test`, lint, typecheck и тесты Rust проходят локально и в Windows CI.
- [ ] NSIS-установщик и отдельный `bla-bla-squad.exe` проверены на чистой Windows-машине или VM.
- [ ] В установщике отображается лицензия, а после установки `LICENSE` и `THIRD_PARTY_NOTICES.md` находятся рядом с приложением.
- [ ] `SHA256SUMS.txt` создан после финальной сборки (и после подписания, если оно выполняется), контрольные суммы проверены.
- [ ] Поведение SmartScreen проверено; статус Authenticode-подписи явно указан в примечаниях к релизу.
- [ ] Вручную опубликованы установщик, отдельный EXE, `SHA256SUMS.txt`, `LICENSE` и `THIRD_PARTY_NOTICES.md` из одного проверенного набора артефактов.

## Сборка и проверки

Нужны Node.js 24, Rust 1.94 или новее и стандартные зависимости Tauri для Windows. Из корня репозитория:

```sh
npm ci
npm test
npm run lint
npm run typecheck
cargo test --manifest-path client/src-tauri/Cargo.toml
npm run tauri:build
npm run release:checksums -w @bla-bla-squad/client
```

Tauri включает корневые `LICENSE` и `THIRD_PARTY_NOTICES.md` в resources установленного приложения рядом с EXE. Корневой `LICENSE` также используется на странице лицензии NSIS.

Артефакты:

- `client/src-tauri/target/release/bundle/nsis/Bla-Bla Squad_0.1.1_x64-setup.exe` — NSIS-установщик;
- `client/src-tauri/target/release/bla-bla-squad.exe` — отдельный EXE без установки;
- `client/src-tauri/target/release/SHA256SUMS.txt` — SHA-256 обоих EXE с путями относительно каталога `release`.

Workflow `.github/workflows/windows-build.yml` выполняет те же проверки и загружает эти файлы вместе с лицензионными документами как GitHub Actions artifact. Автоматическая публикация релиза не настроена.

Для проверки контрольных сумм в Git Bash:

```sh
cd client/src-tauri/target/release
sha256sum -c SHA256SUMS.txt
```

При смене версии нужно синхронно обновить имя NSIS-артефакта в генераторе контрольных сумм и Windows workflow.

## Authenticode и SmartScreen

Authenticode-подпись сейчас **не настроена**. Поэтому Windows SmartScreen может предупреждать о неизвестном издателе; это нужно проверить и честно указать при выпуске. Даже подписанный новый файл может некоторое время вызывать предупреждения SmartScreen.

При наличии сертификата подписание можно выполнить как отдельный необязательный шаг **до** генерации контрольных сумм:

```bat
signtool sign /fd SHA256 /td SHA256 /tr "<RFC3161-timestamp-URL>" /a "<path-to-artifact>"
signtool verify /pa "<path-to-artifact>"
```

Сертификат следует хранить в защищённом хранилище или управляемом HSM, а доступ к нему предоставлять только доверенному процессу подписания. Private keys, пароли и экспортированные сертификаты нельзя добавлять в репозиторий, артефакты или логи.
