# Viva and interview preparation

Numbers below are from the delivered build (test period Aug 2014 – Dec 2015, 1,548 shipments, 11.8% late).

## 30-second pitch

"ChainSight predicts which shipments will arrive late and shows what breaks downstream if a vendor, factory or route fails. I trained four models on 10,320 real USAID shipments with a strict time-based split, modelled the supply chain as a 214-node graph, and built a cascade simulator and a React dashboard on top."

## Project questions

**1. What problem does it solve?** Teams see delays one shipment at a time. This links delay risk (prediction) with structural risk (network), so they can see both *which shipments are likely late* and *which nodes would hurt most if they failed*.

**2. Why this dataset?** It is real, public, has vendors, factories, countries, modes, dates and values, so a supply network can be built from it. The first dataset considered (DataCo) was customer-order data, with no real supplier structure.

**3. What is your target and why is it a proxy?** Late = delivered after scheduled date. No public dataset has real node failures, so lateness stands in for disruption. This is stated in the app and README.

**4. What is data leakage and how did you avoid it?** Using information unavailable at prediction time. I excluded delivered date, delay days and freight. The vendor and lane track-record features only count deliveries completed *before* the row's scheduled date, exclude the row itself, and are shrunk toward the overall rate (K=20) so tiny histories are not over-trusted.

**5. Why a chronological split, not random?** The model is used on the future. A random split lets it learn from shipments after the ones it is tested on, inflating scores.

**6. Which models and which won?** Logistic Regression, Random Forest, Gradient Boosting, XGBoost. Gradient Boosting was chosen on *validation* AUC (test AUC 0.79). Random Forest scored 0.80 on test, but switching after seeing test would invalidate the test set, so I kept the choice.

**7. Accuracy is low. Is that a problem?** Classes are imbalanced (88% on time). Always predicting "on time" is 88% accurate and catches nothing. I tune the threshold for F1 on validation and report recall, precision, PR-AUC and ROC-AUC.

**8. How good is it really?** Moderate. Precision is about 0.29. But the score ranks well: Low band 4% late, Medium 20%, High 29%. Early-years CV AUC is only 0.51–0.59, so the pattern drifts. I report this instead of hiding it.

**9. How do you explain predictions?** Globally with permutation importance; per shipment by occlusion: neutralise one group of features at a time and see how the score changes.

**10. How is the graph built?** Four tiers, site → vendor → channel → country, edge weight = order value. 214 nodes, 454 edges.

**11. Which graph algorithms and why?** Betweenness (bridges), PageRank (importance by flow), Louvain (communities), articulation points (single points of failure; 24 found), combined into a criticality score.

**12. Explain the cascade rule.** A node fails when at least θ (50% default) of its inbound value comes from failed nodes. Repeat until nothing changes. Shipment impact = value of every shipment whose path touches a failed node. θ is a slider because it is an assumption.

**13. Biggest finding?** Failing the SCMS from RDC hub disrupts 81% of value and cuts off 16 of 43 countries.

**14. How does Monte Carlo help?** A single failure is one scenario. Sampling many random failures (probability from historical late rate and model score) gives a distribution of loss: median, 95th percentile, chance of exceeding 10% or 25%.

**15. What would you do with more time or data?** Real lead times and capacities, time-varying networks, calibration, live feeds, retraining, a hosted deployment.

## Tricky follow-ups

* **"Why not 99% accuracy?"** Because the problem is hard and honest evaluation on future data does not give that. A 99% score would suggest leakage.
* **"Is the score a probability?"** No. It is a ranking score. The observed late rate by band is what you quote.
* **"Is the stress test biased?"** Partly: node risk uses model scores on training rows (in-sample), so it is illustrative.
* **"Why does track-record size matter most?"** Partly a time proxy (later in the programme, more history). I flag it as a drift risk.
* **"Is the cascade validated?"** No, there is no ground truth. It is a transparent what-if model with adjustable assumptions.
* **"Why FastAPI / React?"** FastAPI: typed validation, auto docs, fast. React with Plotly and Cytoscape: interactive charts and a network view; the API separates analytics from UI.

## Resume bullets

* Built an end-to-end supply-chain risk platform (FastAPI, React, scikit-learn, XGBoost, NetworkX) on 10k USAID shipments: leakage-safe features, time-based evaluation, 214-node network and cascading-failure simulator.
* Delivered a score that separates shipments into bands with 4% / 20% / 29% observed late rates on unseen future data.
* Identified 24 single points of failure; showed one distribution hub controls 81% of shipment value.
* Shipped an 8-page analytics dashboard with network visualisation, Monte-Carlo stress testing, batch scoring, tests and documentation.

## Live demo order (5 minutes)

1. Command center: filters and map (30 s).
2. Network explorer: colour by community, click a hub (60 s).
3. Simulator: fail SCMS from RDC, play the cascade, lower the threshold, run stress test (90 s).
4. Predictor: score a shipment, show reasons and what-if (60 s).
5. Model lab: say why accuracy is low and show the band chart; mention limits (60 s).
