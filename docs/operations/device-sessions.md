# Persistent sessions

Deployed in #211 on 2026-12-23. The owner verified desktop enrollment and confirmed that the installed iPhone app stayed signed in after reopening and appeared in User Management. Existing sign-ins keep their original expiration until a new password login.

## Enrollment

1. Verify the owner's numeric Admin user ID in the target environment. Set `TRUSTED_DESKTOP_USER_ID` in private server configuration. The default 0 disables desktop enrollment. This account is independent of dashboard notification settings.
2. Generate a fresh high-entropy code in a password manager (at least 32 random bytes before encoding). Set `TRUSTED_DESKTOP_CODE_SHA256` to the lowercase SHA-256 hex digest of the exact printable code without a newline. Keep the code out of Git, logs, shell history and chat. Apply configuration through the environment's normal release procedure.
3. On the iMac in the intended browser profile, open the dashboard login page, expand **Enroll a trusted browser**, enter the code and sign in with the owner's credentials. Verify **This browser** under **Management → HR → User Management**. A rejected code leaves a normal temporary login.
4. Each successful enrollment consumes its code and replaces the previous trusted desktop session. Use a fresh code after logout, revocation or loss of browser storage. Trust follows the browser profile on that dashboard origin. It does not verify physical hardware.

## Operation

- App sign-in on app.myhausin.com automatically enrolls Admins and eligible active Cleaners. The local iPhone proxy uses topass-imac.local in dev. Desktop mobile previews and narrow windows on dashboard domains follow desktop rules.
- The app expires at 72 hours since the last recorded activity. Opening or foregrounding the app counts. Interaction reports are throttled to once per 30 seconds. Background API calls and periodic session checks do not reset inactivity.
- Desktop trust has no server idle deadline. The browser must retain local storage and a host-only HttpOnly cookie, reissued for one year during renewal. Browser policies or long absences can require enrollment again.
- The Admin dialog shows persistent sessions only. Labels come from browser information and may repeat. Remote logout denies the next authenticated request, including an unexpired session JWT. Visible connected clients check every minute. Offline devices may keep previously rendered data visible until reconnection. If server logout fails, revoke the device from another Admin session.
- Password, role and account changes through Doctrine invalidate sessions. Direct database writes bypass Doctrine events. Each persistent request also verifies current eligibility and account fingerprint. Ordinary JWTs and integration logins retain existing behavior.

## Handoff to the production deployment chat

During the separately authorized deployment, verify the owner's production Admin ID independently. Generate a new production-only code using the enrollment procedure above. Never reuse the local code or assume the local account ID applies. Deliver the code privately to the owner through an agreed secure channel, such as a restricted password-manager share. Keep it out of the PR and release record. Ask the owner to confirm **This browser** on the intended desktop and session persistence after reopening the installed iPhone app. Record the outcomes without credentials.

## Release checks

Follow DEPLOYMENT.md. Review migration Version20261223000100 and confirm backup before deployment. It creates device_session and used_desktop_enrollment without altering existing accounts. Apply before running new code. Publish both desktop and mobile builds. Confirm the mobile API proxy forwards Origin, X-Device-Session, Cookie and Set-Cookie, preserves same-origin requests and never caches authentication responses. Use HTTPS in production. Local HTTP proxy testing requires test credentials.

Check a fresh Admin and Cleaner login, browser restart, phone suspend and resume, expired JWT renewal, remote logout, manual logout and an ordinary desktop login. Verify storage and renewal on the installed iPhone app. Ensure an unapproved browser cannot enroll. Test desktop replacement with a new code. Confirm the original browser loses access.

For rollback restore the prior application and mobile builds together and retain the new tables. Previous code cannot consult revocation records for already issued JWTs. Account for the remaining JWT lifetime before rollback. Dropping tables destroys enrollment history and requires separate database review and authorization.
