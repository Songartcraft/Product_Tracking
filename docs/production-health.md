# Sales portal production health

Staff sign in at [sale.songartcraft.com](https://sale.songartcraft.com/).
The Vercel project is `song-art-craft-product-tracking`, built from `main`
with `deploy/` as its root. Supabase Product_Tracking stores staff accounts
and sale records.

The GitHub Actions production health workflow checks the live
`/api/health` endpoint hourly and supports manual runs. A passing result
requires a successful response with both `ok` and `db` set to true. The public
sign-in and admin pages can load during a database outage.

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
