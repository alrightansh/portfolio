// Portfolio copy, one entry per station along the flight path.
// glyph: particles rise out of the terrain to form it. glass: image shown on a glass tile wall.
// id: deep link into the flight (/#id). href + linkText: a link under the caption.
export const STATIONS = [
  // Bio and skills.
  {
    id: "himachal", glyph: "HP", pre: "Anshuman Choudhary", title: "Geospatial engineer", sup: "(Himachal→PwC)",
    caption: "From Himachal Pradesh, now a geospatial data scientist at PwC, with advanced degrees in Geography and Remote Sensing. A special knack for planet Earth: curious about how large systems work, and how they ripple down to shape smaller systems and the people who live within them.",
    href: "/work/", linkText: "Read my bio →",
  },
  {
    id: "toolkit", glyph: "</>", title: "Toolkit", sup: "(skills)",
    caption: "Automation end to end: Python, FME and CI/CD pipelines that turn months of migration work into repeatable runs. Electric and gas UPDM models, asset packages and rule bases. Team management and product development, from first prototype to production.",
    href: "/work/#skills", linkText: "See the full toolkit →",
  },
  // Experience, projects and a companion.
  {
    id: "utility-networks", glyph: "UN", title: "Utility networks", sup: "(PwC)",
    caption: "Geospatial data scientist on the first Esri Platinum team. I have delivered multiple iterations of bulk utility migrations, and I keep enhancing Esri Utility Network systems and how they are deployed across enterprise asset management (EAM) platforms.",
    href: "/work/utility-network/", linkText: "Read the case study →",
  },
  {
    id: "remote-sensing", glyph: "AI", title: "Remote sensing", sup: "(ISRO)",
    caption: "Reading the planet from orbit. I build machine learning models on satellite imagery for land use and land cover, change detection and terrain analysis, then turn them into decisions: advanced hazard and risk mapping, urban risk management and master plan formulation. ISRO–IIRS advanced certifications.",
    href: "/work/research/", linkText: "Read the research →",
  },
  {
    id: "gispost", glass: "/billboards/gispost.webp", pre: "Top project №3", title: "gispost",
    post: "a local-LLM pipeline that reads GIS research every morning",
  },
  {
    id: "paper-peaks", glass: "/billboards/paper-peaks.webp", pre: "Top project №2", title: "Paper Peaks",
    post: "vintage survey sheets raised into 3D terrain: old paper, new mountains",
  },
  {
    id: "makemedizzy", glass: "dizzy", pre: "Top project №1", title: "MakeMeDizzy",
    post: "a self-governing quant desk: regime detection, walk-forward tests, risk gates",
    href: "https://makemedizzy.alrightansh.com/", linkText: "Visit the desk ↗",
  },
  {
    id: "dog", glyph: "🐕", glyphHeight: 2.4, pre: "Top companion", title: "My dog",
    caption: "And yes, I love my dog.",
  },
  // The flight of maps: pinned stops, each drawn by its own script with its own HUD instead of a label. India first, then
  // under two towns, then home to the Himalaya.
  { id: "india-land-cover", atlas: true, india: true, title: "Land cover of India" },
  { id: "kerala", atlas: true, kerala: true, title: "Kerala" },
  { id: "urban-growth", atlas: true, growth: true, title: "Urban growth hotspots" },
  { id: "utilities-in-3d", lidar: true, title: "Utilities in 3D" },
  { id: "groundwater-plume", atlas: true, plume: true, title: "Groundwater plume" },
  { id: "neugal", research: true, title: "Neugal watershed" },
  { id: "sun-and-wind", energy: true, title: "Sun and wind" },
  { id: "himachal-from-orbit", himachal: true, title: "Himachal from orbit" },
  { id: "glacial-lakes", atlas: true, lakes: true, title: "Glacial lakes" },
];

export const OUTRO = { phase1: "You've seen the work", phase2: "Now let's map something" };
