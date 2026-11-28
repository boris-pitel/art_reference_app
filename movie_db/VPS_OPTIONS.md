# VPS research for Frame

Checked November 18, 2026. Scope: a public HTTPS/authenticated video gateway with
a private connection back to the home Frame server and NAS. This is not sizing
for moving the whole AI-search engine, subtitle importer or video transcoding
to a small VPS. No service was purchased or account created.

| Provider / plan | Monthly USD | CPU / RAM | Disk | Published transfer |
| --- | ---: | --- | --- | --- |
| Vultr Regular vc2-1c-2gb | $10 | 1 vCPU / 2 GB | 55 GB | 2048 GB |
| DigitalOcean Basic Regular | $12 | 1 vCPU / 2 GiB | 50 GiB | 2000 GiB |
| Akamai/Linode Shared 2 GB | $12 | 1 vCPU / 2 GB | 50 GB | 2 TB |
| AWS Lightsail Linux with public IPv4 | $12 | 2 vCPU / 2 GB | 60 GB | 3 TB, inbound and outbound combined |

Prices exclude tax and optional backup/snapshot services. Regional capacity and
checkout price must be checked before provisioning; units follow each provider.

Vultr's public API was fetched directly. Plan vc2-1c-2gb reported monthly_cost 10,
ram 2048, vcpu_count 1, disk 55, bandwidth 2048, and supported region ewr
(New Jersey). That is plan-region support, not a reservation of live capacity.
The $5/1 GB plan is an option for a lean gateway trial; 2 GB gives more margin.

DigitalOcean has New York regions; Akamai lists Newark us-east. A nearby East
Coast region is the first choice for this New York home deployment. This is a
placement recommendation, not a measured latency benchmark.

Overage: Vultr publishes $0.01/GB; DigitalOcean publishes $0.01/GiB; Akamai's
shared-plan page publishes $0.005/GB. Lightsail overages start at $0.09/GB, with
both inbound and outbound traffic consuming its allowance. The latter is less
attractive for a relay that receives every film from home before sending it out.
Do not compare the Lightsail 3 TB headline directly with outbound-only quotas.

Hetzner was also checked. Its cost-optimized page currently marks CX23/CAX11
unavailable, and regional prices were not exposed in the fetched pricing page.
Do not reuse older EU prices as a current US quote. It remains an alternative
if European placement or future capacity is acceptable.

Recommendation: trial Vultr vc2-1c-2gb in New Jersey at $10/month, subject to the
checkout quote and an external playback test. DigitalOcean Basic 2 GiB in a New
York region is the $12 alternative. Use a Linux server with HTTPS, an outbound
private home connection and Frame-controlled playback authorization. Keep movies
and transcoding on the NAS; keep AI search/importing at home for this first step.

Bandwidth estimate (our calculation, not measured consumption): 10 Mbit/s for
two hours is 9 GB of video payload. Fifty such viewings/month total 450 GB,
before protocol overhead. High-bitrate originals may use much more. Home upload
and NAS conversion capacity must be measured before promising concurrent users.

Sources:

- https://api.vultr.com/v2/plans
- https://docs.vultr.com/support/platform/billing/how-is-bandwidth-usage-calculated
- https://docs.vultr.com/support/platform/billing/what-is-the-bandwidth-overage-rate
- https://www.digitalocean.com/pricing/droplets
- https://docs.digitalocean.com/platform/billing/bandwidth/
- https://docs.digitalocean.com/platform/regional-availability/
- https://www.akamai.com/cloud/pricing/cpu
- https://www.akamai.com/why-akamai/global-infrastructure/availability
- https://aws.amazon.com/lightsail/pricing/
- https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-faq-data-transfer-allowance.html
- https://www.hetzner.com/cloud/cost-optimized/
