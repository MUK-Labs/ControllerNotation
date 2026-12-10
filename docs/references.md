# Scholarly references

The [references page](https://muk-labs.github.io/ControllerNotation/references.html)
is a selected annotated bibliography, checked on **10 December 2026**. It contains
22 sources grouped into controllers/digital instruments, actions/live electronics,
screen scores, and foundations/context. It is not a systematic review or a claim
that the project implements any published notation standard.

## Selection and verification

Searches combined electroacoustic notation with controller, fader, gesture, action,
tablature, laptop ensemble, and live electronics. Sources include NIME, TENOR,
ICMC, Organised Sound, Computer Music Journal, Leonardo Music Journal, eContact!,
Musica/Tecnologia, and university repositories. Reference lists were followed for
additional relevant work. Preference was given to actual notation examples,
performer instructions, and scholarly accounts of scores used in performance.
Sound description and retrospective documentation are explicitly identified as
context rather than presented as controller instructions.

Annotations are original summaries; the relevance statements are editorial
applications to this workbench. Publisher/proceedings records establish metadata,
and primary full texts support annotations where accessible. Abstract-only or
excerpt-based entries have visible notes: Battier, Hope, Vickery, Patton, Hron,
Faia, and Pestova. Links lead to records or author/institutional full texts;
papers and score reproductions are not redistributed here. A PDF link does not
guarantee permanent availability or unrestricted access.

Metadata decisions worth preserving:

- Huberth/Nanou: the printed paper's title and pp. 96–99 are used; the NIME
  catalogue adds “3D” and gives 96–105.
- Frame: 2023 follows the TENOR and Monash publication records despite the PDF's
  2022 copyright footer.
- Pestova: 2018 follows the publisher's book imprint; Nottingham dates release to
  November 2017. The publisher's contents place the chapter at 131 and the next
  at 160. The chapter DOI is omitted because it could not be independently
  verified against accessible primary metadata.
- Lecours/Bernier: online publication is 24 February 2026; the issue is dated
  December 2025. Both are stated.
- Burns: this entry refers to the 2001 conference paper, not the expanded 2002
  journal version. Its link and title follow the conference PDF.
- Hofmann/Stojak: pp. 64–71 follow the [mdw publication record](https://iwk.mdw.ac.at/publikationen/),
  rather than the individually numbered manuscript's pp. 1–8.

## Updating the bibliography

Edit `docs/references.json`, then run:

```sh
python3 scripts/build_references.py
```

This updates the marked bibliography region in `web/references.html` and the
UTF-8 `web/references.bib` download. Keep both generated files in git: GitHub Pages
serves `web/` directly. Other parts of the HTML page remain hand-editable.
Keep IDs stable because they are used by permalinks and reading recommendations.
Supply a source URL for every record; omit unverified DOI and page fields.
Use `note` for access limitations and material metadata discrepancies.

The entire bibliography is static HTML and remains readable without JavaScript.
Search and topic filtering are progressive enhancements. Printing includes every
reference even when a screen filter is active.
