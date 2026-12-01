# FORMA — RuStore Push setup

Status: server-side HTTP transport and unit tests prepared; production not activated. No provider project or credentials have been verified. This is not a claim that background push works.

## Owner action (one-time)
1. Open https://console.rustore.ru/apps/2063794943/versions, open the FORMA application and go to Push notifications → Projects. Create a push project for package `ru.forma.app` and the existing signed release certificate (not the ephemeral debug certificate).
2. In https://supabase.com/dashboard/project/osxxmmutwehabkvylkki/functions/secrets, store `RUSTORE_PUSH_PROJECT_ID` and `RUSTORE_PUSH_SERVICE_TOKEN` from that push project. Never send the service token in chat, add it to GitHub or bundle it with the Android application. The project ID is not the RuStore application ID.
3. Ensure RuStore is installed on the Samsung and can work in the background.

## Integration remaining after provider configuration
- Check latest supported SDK against https://www.rustore.ru/help/sdk/push-notifications/kotlin-java. Pin the verified version. Integrate with native Capacitor generation in both Android workflows; only the nonsecret push project ID is in the app. Preserve the release signature and all existing native plugins.
- Bind device token to a verified administrator account server-side; revoke on logout, permission withdrawal or replacement; handle token rotation. Store tokens in a restricted database table with no anonymous/authenticated direct reads.
- After insert of an admin_notifications record enqueue by notification ID/device ID; idempotent and transactionally independent of provider HTTP. A trusted server worker calls the transport in supabase/functions/_shared/rustore-push.js, with bounded retries, no secret logging and inactive-token handling. Do not send credentials, member names, medical or personal details on the lock screen.
- Keep unread counters and existing in-app notifications unchanged. Suppress duplicate local notifications only after remote registration is confirmed; handle foreground and background consistently.
- Test permissions, invalid/rotated token, revoked admin/account, retries, provider acceptance, and real receipt on Samsung with FORMA closed. Provider acceptance alone is not delivery confirmation.
- Enable the production worker and publish a new signed Android build only after configuration and end-to-end checks.

Provider API reference: https://www.rustore.ru/help/sdk/push-notifications/send-push-notifications
