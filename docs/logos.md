# Company logos

`python -m pipeline logos` writes `data/logos.json`; `.github/workflows/logos.yml` runs it
every 6 hours and saves the file to the `data` branch.

- **Where they come from.** The hiring systems' public job data has no logo field, so each logo
  is the icon on the company's own website: its `apple-touch-icon` or `icon` link, then
  `/apple-touch-icon.png` and `/favicon.ico`. robots.txt is respected on every host asked. No
  logo service is used, by the pipeline or by the visitor's browser.
- **How often.** At most 300 sites a run. A found logo is checked again after 60 days, a missing
  one after 14.
- **Size.** 96 px WebP, about 1 to 3 KB each. The web build writes one file per company and a
  small index, so a page loads only the logos it shows.
- **Left out:** icons under 32 px, wide wordmarks, empty pictures, and a picture that 3 or more
  differently named sites share (a website builder's default icon). A white mark on a clear
  background is put on black so it can be seen.
- **On the site.** `web/src/components/CompanyLogo.tsx` is the one component to use:
  `<CompanyLogo id="acme.com" name="Acme" size="sm" />`. It shows the initials until the picture
  has loaded, in a box of fixed size. Without a domain, only an exact name match counts.
