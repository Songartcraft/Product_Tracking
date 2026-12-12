# Sales portal production health

Staff sign in at [sale.songartcraft.com](https://sale.songartcraft.com/).
The Vercel project is `song-art-craft-product-tracking`, built from `main`
with `deploy/` as its root. Supabase Product_Tracking stores staff accounts
and sale records.

The GitHub Actions production health workflow sends one uncached request to
`/api/db-ping` every hour at minute 17, and supports manual runs. The endpoint
reads one settings row from Supabase and returns an empty HTTP 204 on success
or an empty HTTP 503 when the read fails. It does not fetch sales, photos, or
staff records and makes no writes. Supabase counts real database reads as
activity, but the Free plan does not guarantee continuous availability.

Use `/api/health` for an on-demand check with database and photo-storage
configuration details. The public sign-in and admin pages can load during a
database outage.

If the check fails, look at Product_Tracking in the Supabase dashboard and
check Vercel function logs. If Supabase paused the project, resume the
existing project to preserve its records. After recovery, rerun the health
check, verify staff passcode sign-in, and confirm that a legitimate sale
appears in Admin Sales. Reconcile sales logged outside the portal during
the outage before entering any missing records.

Enable notifications for failed GitHub Actions runs on the account that
owns the schedule. GitHub can disable scheduled workflows in an inactive
public repository after 60 days. Use an external uptime monitor for
continuous coverage if the repository is rarely updated. A paid Supabase
plan prevents automatic pauses for inactivity.
