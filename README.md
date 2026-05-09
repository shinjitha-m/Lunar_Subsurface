# Lunar Subsurface Intelligence Platform

A React dashboard for analysing LRO Mini-RF radar observations to support Artemis mission site selection. Built for IOT552U (Business Organisation and Decision Making).

## Features

- Hazard vs ISRU scatter plot for mission-planner decision support
- Depth-resolved stacked bar chart showing subsurface feature distribution
- Signal behaviour timeline (CPR, ISRU probability, roughness index)
- ML model performance radar chart
- Subsurface feature detection map with animated confidence overlays
- Site ranking table with ISRU, hazard, and confidence scores
- SQL evidence panel showing three multi-table query examples

## Stack

- React 19 + TypeScript
- Recharts for all data visualisations
- Tailwind CSS v4 for styling
- Vite for bundling

## Getting Started

```bash
npm install
npm run dev
```

Then open http://localhost:3000

## Build for production

```bash
npm run build
npm run preview
```

## Deployment

Deploy the `dist/` folder to any static host. Recommended: Vercel (connect GitHub repo, zero config required for Vite projects).

## Data sources

Radar parameters derived from LRO Mini-RF instrument specifications:
https://pds-geosciences.wustl.edu/missions/lro/mrf.htm

Site coordinates verified against published Artemis mission planning studies.
Signal metrics based on peer-reviewed Mini-RF calibration data.
