# CrowdSec

QueueUp can work with a [CrowdSec](https://www.crowdsec.net/) Security Engine you already run. It does three things:

- **Blocks banned addresses.** Every request is checked against CrowdSec's bans before anything else runs; a banned visitor gets a short "Your address is blocked on this server." answer and nothing else. The container's health check (`/healthz`) is never blocked.
- **Lets Super administrators see and manage the bans.** The Administrator page's **CrowdSec** section lists the bans in force, blocks an address or a range (for example `203.0.113.0/24`) for an hour up to 30 days, and unblocks.
- **Bans addresses that keep failing.** QueueUp signs people in through their providers, so there are no passwords to guess; instead it counts the things a guesser or a flood does: a wrong room invite code, friend code or mini game lobby code, a bad API key on `/api/v1`, a failed sign-in captcha, and running into the rate limit (counted at most once a minute). Five of them from one address within ten minutes ban it in CrowdSec for four hours.

## Setting it up

All of it is in the Administrator page's **CrowdSec** section (Super administrators only). Changes apply at once.

1. **Local API address**: where QueueUp reaches CrowdSec, with no path, for example `http://crowdsec:8080` when both containers share a Docker network.
2. **Bouncer key**: run `cscli bouncers add queueup` on the CrowdSec side and paste the key it prints. This is enough to block banned addresses and to list the bans.
3. **Machine ID and password** (optional): run `cscli machines add queueup --auto -f -` and copy the `login` and `password` it prints. Without them the list is read-only and failures are not reported.
4. Press **Test** to check the address and both credentials, then switch on **Block addresses CrowdSec has banned**.

Both secrets are write-only: QueueUp never shows them again. They are stored encrypted with `SESSION_SECRET`, like the integration keys.

### Behind a reverse proxy or the tunnel

QueueUp must see each visitor's own address. The section shows the address it sees for you: if that is your proxy's, check `TRUST_PROXY`. Addresses on your own network (10.x, 172.16–31.x, 192.168.x, loopback and the like) are never reported, so a proxy QueueUp cannot see past can never be banned and lock everyone out; it does mean nothing is reported until the real addresses come through.

## When CrowdSec cannot be reached

**Let people in** (the default) skips the check until CrowdSec answers again. **Block everyone** refuses every visitor while CrowdSec is down, except addresses on your own network, so you can still get in from home to fix it. Each answer from CrowdSec is remembered for five seconds; a request waits at most one second for it. The settings themselves are re-read every 30 seconds.

## Getting back in

QueueUp will not let an administrator block the address they are using. If you are locked out anyway (a ban from another bouncer or scenario, or **Block everyone** while CrowdSec is down and you are away from home), either remove the ban on the CrowdSec side (`cscli decisions delete --ip <address>`), or start QueueUp with `CROWDSEC_DISABLE=true`, which switches blocking and reporting off whatever the settings say. Remove it and restart once you have fixed things.

## What the list shows

Bans added from the page appear with origin `cscli`; the ones QueueUp adds for repeated failures have origin `crowdsec` and scenario `queueup/repeated-failures`, next to the bans your other scenarios make. Bans from CrowdSec's community blocklists (origin `CAPI` or `lists`) are enforced but only counted, not listed: there can be tens of thousands. Only `ban` decisions block; other kinds such as `captcha` are listed but not enforced.

## Going further

QueueUp is one bouncer. For flood (DDoS) protection, put CrowdSec in front of it too:

- Install a bouncer on your reverse proxy (Traefik, Caddy, nginx) or the host firewall, so banned addresses are dropped before they reach QueueUp at all.
- Have CrowdSec read your reverse proxy's access logs with the `crowdsecurity/http-dos` and `crowdsecurity/base-http-scenarios` collections; their bans then apply in QueueUp too.
- Behind Cloudflare (or the built-in tunnel), Cloudflare's own rate limiting and the CrowdSec Cloudflare bouncer stop floods at the edge, which QueueUp cannot do from inside.

## Limits

- Tested against a stand-in for the CrowdSec Local API that answers as its documentation describes, not yet against a real CrowdSec.
- QueueUp checks addresses one at a time; it does not pull CrowdSec's whole decision stream.
- Failures are counted in memory, so a restart starts the count again.
