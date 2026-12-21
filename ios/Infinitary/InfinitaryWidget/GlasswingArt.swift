import CoreGraphics
import Foundation

/// Glasswing's measured art as the generated scene data carries it (src/renderer/src/character/glasswing.ts, written
/// by scripts/generate-phone-scene.ts): flat arrays, every contour already a point a unit apart.
struct GlasswingData: Decodable, Sendable {
    let center: [Double]
    let radius, stageRadius, stageUnits: Double
    let wingCenter: [Double]
    let wingSolid, listenSettleS, helloS: Double
    /// The outline and the open wing's contour, x then y.
    let shell, hole: [Double]
    /// The mesh points, x, y, radius, and the threads between them as index pairs.
    let stars: [Double]
    let threads: [Int]
    /// A mesh point's fan to a contour, four numbers each: star, border, contour index, reach.
    let facets: [Int]
    /// The dotted outline's beads, one array for each border, five numbers each: x, y, radius, band, contour index.
    let beads: [[Double]]
    /// The wake's motes, seven numbers each: x, y, phase, radius, run length, brightness group, rank.
    let cloud: [Double]
}

/// The art as the painters read it. The app's scene painter and the widget's still bird both build one from the same
/// data, so this file compiles into both targets.
struct GlasswingArt: Sendable {
    struct Bead: Sendable { let x, y, r: Double; let band, j: Int }
    struct Facet: Sendable { let star, border, j, reach: Int }
    struct Mote: Sendable { let x, y, b, r: Double; let n, g: Int; let u: Double }

    let center: CGPoint, wingCenter: CGPoint
    let radius, stageRadius, stageUnits, wingSolid, listenSettleS, helloS: Double
    let shell: [CGPoint], hole: [CGPoint]
    let stars: [CGPoint], starRadius: [Double]
    let threads: [(Int, Int)]
    let facets: [Facet]
    let beads: [[Bead]]
    let cloud: [Mote]

    /// Art units to stage units: the body's radius is `stageRadius` of the stage's `stageUnits`.
    var unit: Double { stageRadius / radius }

    init(_ data: GlasswingData) {
        center = CGPoint(x: data.center[0], y: data.center[1]); wingCenter = CGPoint(x: data.wingCenter[0], y: data.wingCenter[1])
        radius = data.radius; stageRadius = data.stageRadius; stageUnits = data.stageUnits
        wingSolid = data.wingSolid; listenSettleS = data.listenSettleS; helloS = data.helloS
        func points(_ flat: [Double]) -> [CGPoint] { stride(from: 0, to: flat.count - 1, by: 2).map { CGPoint(x: flat[$0], y: flat[$0 + 1]) } }
        shell = points(data.shell); hole = points(data.hole)
        stars = stride(from: 0, to: data.stars.count - 2, by: 3).map { CGPoint(x: data.stars[$0], y: data.stars[$0 + 1]) }
        starRadius = stride(from: 0, to: data.stars.count - 2, by: 3).map { data.stars[$0 + 2] }
        threads = stride(from: 0, to: data.threads.count - 1, by: 2).map { (data.threads[$0], data.threads[$0 + 1]) }
        var facetList: [Facet] = []
        for i in stride(from: 0, to: data.facets.count - 3, by: 4) {
            facetList.append(Facet(star: data.facets[i], border: data.facets[i + 1], j: data.facets[i + 2], reach: data.facets[i + 3]))
        }
        facets = facetList
        var beadGroups: [[Bead]] = []
        for flat in data.beads {
            var group: [Bead] = []
            for i in stride(from: 0, to: flat.count - 4, by: 5) {
                group.append(Bead(x: flat[i], y: flat[i + 1], r: flat[i + 2], band: Int(flat[i + 3]), j: Int(flat[i + 4])))
            }
            beadGroups.append(group)
        }
        beads = beadGroups
        var motes: [Mote] = []
        for i in stride(from: 0, to: data.cloud.count - 6, by: 7) {
            let c = data.cloud
            motes.append(Mote(x: c[i], y: c[i + 1], b: c[i + 2], r: c[i + 3], n: Int(c[i + 4]), g: Int(c[i + 5]), u: c[i + 6]))
        }
        cloud = motes
    }

    /// The widget's own read of the app's scene data, which its build copies in beside the fonts; nil if it is missing.
    static func fromBundle(_ bundle: Bundle = .main) -> GlasswingArt? {
        struct Wrapper: Decodable { let glasswing: GlasswingData }
        guard let url = bundle.url(forResource: "PhoneSceneData.generated", withExtension: "json"),
              let data = try? Data(contentsOf: url), let wrapper = try? JSONDecoder().decode(Wrapper.self, from: data) else { return nil }
        return GlasswingArt(wrapper.glasswing)
    }
}
