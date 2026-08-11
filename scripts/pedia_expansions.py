"""Deep encyclopedic expansions merged into cornerstone articles."""

EXPANSIONS = {
    "scan-to-bim": [
        (
            "Scan density, range, and modelling truth",
            """
<p>Laser scanners report range noise that grows with distance and incidence angle. A wall scanned at 40&nbsp;m with grazing beams will not support the same millimetre claims as a wall scanned at 8&nbsp;m face-on. When you write a Scan-to-BIM specification, require the capture team to declare expected point spacing on critical surfaces <em>at the object</em>, not merely scanner “high density” presets.</p>
<p>Modellers should refuse fabrication-level promises on surfaces the beam never reliably saw. Hidden faces behind insulation, above hard lids, or inside shafts must be labelled <strong>not verified</strong> — or recaptured. Absence of points is information, not permission to invent geometry.</p>
<ul>
<li><strong>Architectural envelopes:</strong> openings, reveals, and slab edges usually decide renovation feasibility.</li>
<li><strong>Structural:</strong> member sizes and camber visible in cloud may differ from drawings — record both.</li>
<li><strong>MEP:</strong> model trunks and congested crossings first; long flexible runs often do not deserve LOD&nbsp;400.</li>
</ul>
""",
        ),
        (
            "Coordinate systems and federation",
            """
<p>Scan-to-BIM fails quietly when coordinates are wrong. Establish:</p>
<ol>
<li>Project shared coordinate system / site survey frame.</li>
<li>Survey control report used in registration.</li>
<li>Revit origin / survey point / project base point strategy.</li>
<li>How design models will link (origin-to-origin vs shared coordinates).</li>
</ol>
<p>If the as-built is 180&nbsp;mm off the architectural grid, clash detection becomes theatre. Serious studios publish the coordinate method in the BEP excerpt attached to the proposal.</p>
""",
        ),
        (
            "Industrial vs occupied-building Scan-to-BIM",
            """
<p>Industrial plants with repetitive pipe racks favour semi-automated cylinder extraction. Occupied offices, hospitals, and schools favour expert manual modelling because clutter and mixed vintages break automation. Heritage assets add deformation: walls are not true planes; forcing them into perfect Revit walls may look clean and be wrong.</p>
<p>Choose method by asset class. Publish samples from <em>your</em> asset class, not a glossy refinery demo, when you sell hospital work.</p>
""",
        ),
        (
            "Acceptance criteria you can put in a contract",
            """
<ol>
<li>LOD matrix initialled by both parties.</li>
<li>Tolerance table by element class.</li>
<li>Minimum QA sampling rate (e.g. critical openings 100%; random structural sample 10%).</li>
<li>Deviation report format and software.</li>
<li>Revision rounds included.</li>
<li>Exclusions list (furniture, soft ceilings, below-diameter thresholds).</li>
<li>File formats and Revit version freeze.</li>
</ol>
<p>Encyclopedic knowledge becomes commercial power when you teach the buyer to buy correctly — then you are the obvious vendor who already works that way.</p>
""",
        ),
        (
            "Field-to-model roles and RACI",
            """
<table>
<thead><tr><th>Role</th><th>Owns</th><th>Typical failure if missing</th></tr></thead>
<tbody>
<tr><td>Survey / scan lead</td><td>Control, density, registration report</td><td>Beautiful model on a wrong datum</td></tr>
<tr><td>Information manager</td><td>BEP, CDE status, naming</td><td>Unusable file chaos</td></tr>
<tr><td>BIM lead</td><td>LOD matrix, family strategy, federation</td><td>Inconsistent detail</td></tr>
<tr><td>Modellers</td><td>Package production + issue logs</td><td>Silent assumptions</td></tr>
<tr><td>QA reviewer</td><td>Deviation sampling, sign-off</td><td>Unfalsifiable deliverables</td></tr>
<tr><td>Client reviewer</td><td>Purpose confirmation, acceptance</td><td>Scope creep after delivery</td></tr>
</tbody>
</table>
""",
        ),
        (
            "Security, privacy, and occupied assets",
            """
<p>Point clouds of hospitals, defence, justice, and data centres are sensitive. Contracts should cover NDA, storage region, retention, face-blurring where required, and who may sub-process. A studio that treats clouds like casual Dropbox folders is not ready for serious owners — regardless of modelling skill.</p>
""",
        ),
    ],
    "what-is-bim": [
        (
            "Information requirements beat slogans",
            """
<p>Employers who say “we require BIM” without Exchange Information Requirements get random detail. Practitioners translate BIM into testable asks: which objects, which properties, which classification, which geolocation, which CDE state, which deliverable milestones.</p>
""",
        ),
        (
            "Federated models and the myth of one file",
            """
<p>Most projects federate multiple discipline models. Authority boundaries matter: who owns the slab edge where architecture and structure meet? BIM execution plans assign those edges. Without assignment, clash meetings become politics.</p>
""",
        ),
        (
            "BIM for renovation programmes",
            """
<p>Renovation without Scan-to-BIM is optimistic design on fictional existing conditions. The information model must include verified as-built zones, assumed zones, and demolition objects.</p>
""",
        ),
        (
            "Skills inside a competent BIM team",
            """
<ul>
<li>Model authors who understand construction assemblies, not only software clicks.</li>
<li>Coordinators who can triage clash significance.</li>
<li>Information managers who police naming, status, and exchanges.</li>
<li>For Scan-to-BIM: survey literacy plus modelling judgment.</li>
</ul>
""",
        ),
    ],
    "bim-services": [
        (
            "How to write an RFP that quality vendors respect",
            """
<p>Include purpose, LOD matrix template, sample cloud or drawings, security requirements, pilot scope, and acceptance tests. Vendors who reply with only a per-sq-ft number and a stock brochure are bidding a different product than vendors who mark up your matrix.</p>
""",
        ),
        (
            "Pilots as risk instruments",
            """
<p>A pilot on production rules measures communication, QA honesty, and throughput. Define success criteria: deviation thresholds, turnaround, and issue-log quality.</p>
""",
        ),
        (
            "Onshore, nearshore, offshore",
            """
<p>Cost follows labour markets; risk follows communication, standards fluency, and legal venue. High-performing studios blend client-facing information management with distributed production — provided QA ownership stays clear.</p>
""",
        ),
    ],
    "lod-levels-in-bim": [
        (
            "LOD vs LOI — stop mixing acronyms",
            """
<p><strong>LOD</strong> is about reliability of the element for a use. <strong>LOI</strong> is information richness. Define both in the BEP. Do not paste “LOD&nbsp;400” onto a schedule column and assume fabricators are safe.</p>
""",
        ),
        (
            "Scan-to-BIM LOD examples that prevent arguments",
            """
<ul>
<li>Walls to unfinished face vs finished face — pick one.</li>
<li>Duct: insulation included in OD or separate?</li>
<li>Steel: connection details modelled or schematic with survey points?</li>
<li>Terrain: TIN referenced or modelled as topography?</li>
</ul>
""",
        ),
    ],
    "scan-to-bim-cost": [
        (
            "Worked example logic (illustrative)",
            """
<p>Imagine 2,500&nbsp;m² office, architecture + primary structure only, LOD&nbsp;300, clean registered cloud, standard QA. Production might be a fraction of the effort of the same area with full MEP LOD&nbsp;350 in a hospital interstitial floor. Quotes that ignore that ratio are uninformed.</p>
<p>Ask vendors for assumed production rates by package type. Serious studios know their numbers.</p>
""",
        ),
        (
            "Hidden costs buyers miss",
            """
<ul>
<li>Recapture days when occlusion is severe.</li>
<li>Coordinate transformation when survey frames differ.</li>
<li>Family creation for equipment-heavy plants.</li>
<li>Extra federation rounds with active design changes.</li>
</ul>
""",
        ),
    ],
    "5d-bim": [
        (
            "Why 5D fails on pretty models",
            """
<p>If walls lack proper layers or ducts are placeholders, schedules lie. Align modelling rules with the method of measurement first.</p>
""",
        ),
        (
            "Scan-to-BIM into 5D",
            """
<p>Existing-condition quantities for demolition and refurbishment are often more valuable than design quantities — a clear ROI story for Scan-to-BIM.</p>
""",
        ),
    ],
    "4d-bim": [
        (
            "Time-based clashes",
            """
<p>Two objects can be spatially fine and still collide in time — temporary works occupying a zone needed later. 4D makes those visible when the schedule is real.</p>
""",
        ),
    ],
    "iso-19650": [
        (
            "CDE states in practice",
            """
<p>Work in progress, Shared, Published, Archived — each state has permission and purpose. Scan clouds and as-built models should move through the same discipline as design models.</p>
""",
        ),
    ],
    "point-cloud-to-bim": [
        (
            "Classification and segmentation",
            """
<p>Classify floors, ceilings, walls, steel, and MEP where tools allow. Segmentation enables semi-automation, but classification errors propagate — spot-check congested areas manually.</p>
""",
        ),
        (
            "Uncertainty budgets",
            """
<p>Total uncertainty stacks registration error, instrument noise, modelling judgment, and round-off. Publish an uncertainty budget for high-stakes openings.</p>
""",
        ),
    ],

    "bim-software": [
        ("Authoring vs coordination vs CDE", """
<p>Pick tools by information exchange, not brand loyalty. Authoring (Revit/Tekla) creates objects; coordination (Navisworks/Solibri) federates and checks; the CDE governs status. Scan-to-BIM adds registration/ReCap-class tools upstream. Buying licenses without a BEP produces empty seats.</p>
"""),
        ("Cost reality for studios", """
<p>Software cost is rarely the binding constraint versus trained modellers and QA time. Ask vendors which versions they freeze per project so your federations do not break mid-flight.</p>
"""),
        ("Open formats and longevity", """
<p>IFC and careful native-file discipline matter for owners who outlive a single contractor. For Scan-to-BIM renovations, native Revit plus documented coordinates usually dominates short-term delivery; plan exports deliberately.</p>
"""),
    ],
    "as-built-bim": [
        ("Verification methods ranked", """
<ol>
<li>Full zonal Scan-to-BIM with deviation reporting</li>
<li>Selective survey of critical embeds/openings</li>
<li>Redline updates to design models (weakest geometric claim)</li>
</ol>
<p>Never label a design model “as-built” without a verification method in writing.</p>
"""),
        ("Handover and FM", """
<p>As-built BIM becomes useful to operators when asset IDs, spaces, and maintainable equipment are structured — not when every screw is modelled. Pair geometry claims with LOI requirements.</p>
"""),
    ],
    "infrastructure-bim": [
        ("Corridor information vs building storeys", """
<p>Infrastructure models reference alignments and stations more than floor numbers. Clash rules must include construction sequence and temporary works. Reality capture from mobile mapping often seeds as-built corridors the way terrestrial scans seed buildings.</p>
"""),
        ("When building BIM skills transfer", """
<p>Structures, MEP in stations, and underground interfaces still need building-style discipline modelling. Hybrid teams outperform pure building bureaus on tunnels and dams when survey literacy is present.</p>
"""),
    ],
    "laser-scan-to-bim": [
        ("Targets, spheres, and traverse strategy", """
<p>Insufficient overlap or missing control creates registration drift that modelling cannot fix. Specify control before the scanner leaves the van. Recapture loops should be priced as a contingency, not a surprise.</p>
"""),
        ("Indoor mobile vs tripod", """
<p>Mobile mapping speeds large floorplates; tripod terrestrial still wins for high-accuracy MEP congestion when time-of-flight density and incidence are controlled. Hybrid capture is normal on hospitals and plants.</p>
"""),
    ],
    "scan-to-bim-revit": [
        ("Workset and link strategy", """
<p>Separate architecture, structure, and MEP worksets or models early. Keep clouds cropped per floor. Document shared coordinates once and lock them. Performance issues are usually cloud-management issues, not “Revit is slow” folklore.</p>
"""),
        ("Family libraries for as-builts", """
<p>Resist modelling every manufacturer twin. Use generic hosted families with verified clearances unless the client’s LOI demands product data. Over-detailing without verification invents false certainty.</p>
"""),
    ],
    "scan-to-bim-workflow": [
        ("Gate reviews that prevent rework", """
<ul>
<li>Gate A — purpose + LOD matrix signed</li>
<li>Gate B — registration report accepted</li>
<li>Gate C — sample zone modelled + QA’d before full production</li>
<li>Gate D — federation with design models</li>
<li>Gate E — publish package + exclusions log</li>
</ul>
"""),
        ("Issue log hygiene", """
<p>Ambiguous geometry should become tickets with cloud screenshots, not silent modeller guesses. Clients who refuse to answer tickets inherit the risk — write that into the BEP.</p>
"""),
    ],
    "digital-twin-and-bim": [
        ("Minimum viable twin", """
<p>Start with verified geometry, stable asset IDs, and one operational workflow (maintenance navigation or space management). Sensor sprawl before information hygiene creates expensive dashboards on fiction.</p>
"""),
        ("Scan cadence for twins", """
<p>Twins drift as the asset changes. Plan periodic re-scan of high-churn zones rather than a single heroic Scan-to-BIM event.</p>
"""),
    ],
    "4d-bim": [
        ("WBS alignment checklist", """
<p>If activities cannot map cleanly to model elements, fix the WBS or the model packaging before buying 4D software theatre. Update rhythm matters more than rendering quality.</p>
"""),
        ("Renovation 4D with as-builts", """
<p>Demolition and temporary protection sequences need honest existing conditions. Scan-to-BIM is often the prerequisite, not an optional extra.</p>
"""),
    ],
    "5d-bim": [
        ("Method of measurement first", """
<p>NRM, CSI, or local MoM must drive modelling rules. Otherwise estimators rebuild takeoffs and the 5D label becomes marketing. Publish the measurement assumptions in the BEP.</p>
"""),
        ("Existing-condition quantities", """
<p>Demolition and refurbishment budgets improve when as-built quantities come from verified models. That ROI story is clearer than speculative design 5D on immature geometry.</p>
"""),
    ],
    "iso-19650": [
        ("EIR to BEP chain", """
<p>Appointing parties state needs; appointed parties plan responses in the BEP. Scan-to-BIM packages need explicit acceptance criteria inside that chain — otherwise “as-built” is undefined.</p>
"""),
        ("Security and ISO 19650-5 thinking", """
<p>Information security is part of modern BIM appointments. Cloud storage regions, access control, and retention for point clouds should be written down before files move.</p>
"""),
    ],

}
