import InfinitaryKit
import SwiftUI

/// The colors the widget draws with: the record's palette for the base iOS draws the widget in, or the app's built-in
/// Dark and Light when the record carries none.
struct GlanceColors {
    let background, surface, line, text, secondary, muted, accent, hot, wire, wireDim: Color

    init(_ colors: PhoneGlance.Colors?, dark: Bool) {
        let shipped = dark ? PhoneGlance.Colors.shipped.dark : PhoneGlance.Colors.shipped.light
        let palette = colors.map { dark ? $0.dark : $0.light } ?? shipped
        // A color the record holds but cannot be read, such as one a later app writes differently, takes the built-in one.
        func color(_ path: KeyPath<PhoneGlance.Palette, String>) -> Color {
            Self.color(palette[keyPath: path]) ?? Self.color(shipped[keyPath: path]) ?? .gray
        }
        background = color(\.background); surface = color(\.surface); line = color(\.line); text = color(\.text)
        secondary = color(\.secondary); muted = color(\.muted); accent = color(\.accent); hot = color(\.hot)
        wire = color(\.wire); wireDim = color(\.wireDim)
    }

    /// `#rrggbbaa` as the app writes it.
    static func color(_ hex: String) -> Color? {
        guard hex.count == 9, hex.first == "#", let value = UInt32(hex.dropFirst(), radix: 16) else { return nil }
        func part(_ shift: UInt32) -> Double { Double((value >> shift) & 0xff) / 255 }
        return Color(.sRGB, red: part(24), green: part(16), blue: part(8), opacity: part(0))
    }
}

extension EnvironmentValues {
    @Entry var glanceColors = GlanceColors(nil, dark: true)
    /// Whether taps on the glance open Infinitary. Check what's waiting turns it off: iOS draws nothing of an action's
    /// view that holds a `Link` or a `widgetURL`, so its medium view shows the same rows without them.
    @Entry var glanceOpens = true
}

/// A row that opens `url` from the widget and is a plain row where the glance opens nothing.
struct GlanceLink<Label: View>: View {
    let url: URL
    @ViewBuilder let label: Label
    @Environment(\.glanceOpens) private var opens

    var body: some View {
        if opens { Link(destination: url) { label } } else { label }
    }
}

/// The widget's tap target, left off where the glance opens nothing.
struct GlanceURL: ViewModifier {
    let url: URL
    @Environment(\.glanceOpens) private var opens

    func body(content: Content) -> some View {
        if opens { content.widgetURL(url) } else { content }
    }
}

/// The first mate as Home draws it at rest, Glasswing in its settled pose, still: a widget plays no motion. Where the
/// app's scene data is missing from the widget it draws the settled tesseract instead. The crew stands around it as
/// still birds' marks: a working task is one ember dot, a local job counted among them being its ring instead; six marks at most; a task banked on checks rests in a dashed cyan ring
/// and one on local work in a dashed ember ring, steady, as Home draws the same waits. A record that holds no wait
/// counts (`checks` and `jobs` nil) draws none.
struct GlanceFirstMate: View {
    let working: Int
    var checks = 0
    var jobs = 0
    @Environment(\.glanceColors) private var colors
    @Environment(\.colorScheme) private var scheme
    private static let art = GlasswingArt.fromBundle()

    var body: some View {
        Canvas { context, size in
            let side = min(size.width, size.height)
            let center = CGPoint(x: size.width / 2, y: size.height / 2)
            if let art = Self.art { drawBird(art, in: &context, center: center, side: side) } else { drawTesseract(in: &context, center: center, side: side) }
            // A job is also in `working`, so its ember dot is the ring: dots are working less jobs, rings follow, six in all.
            let counts = PhoneGlance.marks(working: working, checks: checks, jobs: jobs)
            let marks = Array(repeating: Mark.work, count: counts.dots) + Array(repeating: Mark.checks, count: counts.checks) + Array(repeating: Mark.job, count: counts.jobs)
            for (n, mark) in marks.enumerated() {
                let angle = -Double.pi / 2 + Double(n) * 2 * .pi / 6 + .pi / 6
                let dot = CGPoint(x: center.x + cos(angle) * side * 0.46, y: center.y + sin(angle) * side * 0.42)
                switch mark {
                case .work:
                    context.fill(Path(ellipseIn: CGRect(x: dot.x - 2.5, y: dot.y - 2.5, width: 5, height: 5)), with: .color(colors.hot))
                case .checks, .job:
                    let hue = mark == .checks ? colors.accent : colors.hot
                    context.fill(Path(ellipseIn: CGRect(x: dot.x - 1.8, y: dot.y - 1.8, width: 3.6, height: 3.6)), with: .color(hue))
                    context.stroke(Path(ellipseIn: CGRect(x: dot.x - 4.5, y: dot.y - 4.5, width: 9, height: 9)), with: .color(hue.opacity(0.7)),
                                   style: StrokeStyle(lineWidth: 1, dash: [2.4, 2]))
                }
            }
        }
        .accessibilityLabel(PhoneMessages.phoneCharacterFirstMate())
    }

    private enum Mark { case work, checks, job }

    /// The bird at rest as Home draws it: white on a dark base and the app's ink on a light one, no fill. The outline is
    /// its dotted beads, the mesh's threads run only inside the outline and outside the open wing, and the wake trails to
    /// the left, all in one steady tone.
    private func drawBird(_ art: GlasswingArt, in context: inout GraphicsContext, center: CGPoint, side: Double) {
        let k = side * 0.8 / art.stageUnits * art.unit
        let ink = scheme == .dark ? Color.white : Color(.sRGB, red: 34 / 255, green: 71 / 255, blue: 97 / 255)
        func at(_ p: CGPoint) -> CGPoint { CGPoint(x: center.x + (p.x - art.center.x) * k, y: center.y + (p.y - art.center.y) * k) }
        func inside(_ p: CGPoint) -> Bool {
            var odd = false
            for ring in [art.shell, art.hole] {
                var j = ring.count - 1
                for i in 0..<ring.count {
                    let a = ring[i], b = ring[j]
                    if (a.y > p.y) != (b.y > p.y), p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x { odd.toggle() }
                    j = i
                }
            }
            return odd
        }
        let within = art.stars.map(inside)
        // The wake, at rest: separate flecks and small curved wisps behind the bird, fading toward the widget's left edge.
        let edge = art.center.x - center.x / k
        let tones = [0.53, 0.61, 0.72, 0.82]
        for mote in art.cloud {
            var f = mote.x > 500 ? 1 : min(1, max(0, (480 - mote.x) / 58)) * min(1, max(0, (mote.x + 69) / 50))
            let x = min(1, max(0, (mote.x - edge) / 96)); f *= x * x * (3 - 2 * x)
            if f <= 0 { continue }
            let r = max(0.5, mote.r * f * max(1, 0.38 / k) * k)
            let p = at(CGPoint(x: mote.x, y: mote.y))
            context.fill(Path(ellipseIn: CGRect(x: p.x - r, y: p.y - r, width: r * 2, height: r * 2)), with: .color(ink.opacity(tones[mote.g])))
        }
        var threads = Path()
        for (a, b) in art.threads where within[a] && within[b] { threads.move(to: at(art.stars[a])); threads.addLine(to: at(art.stars[b])) }
        context.stroke(threads, with: .color(ink.opacity(0.235 + 0.2)), lineWidth: 0.6)
        var beads = Path()
        for group in art.beads {
            for (i, bead) in group.enumerated() where i % 2 == 0 {
                let r = max(0.6, bead.r * k), p = at(CGPoint(x: bead.x, y: bead.y))
                beads.addEllipse(in: CGRect(x: p.x - r, y: p.y - r, width: r * 2, height: r * 2))
            }
        }
        context.fill(beads, with: .color(ink.opacity(0.75)))
        var dots = Path()
        for (i, star) in art.stars.enumerated() where within[i] {
            let r = max(0.8, art.starRadius[i] * k), p = at(star)
            dots.addEllipse(in: CGRect(x: p.x - r, y: p.y - r, width: r * 2, height: r * 2))
        }
        context.fill(dots, with: .color(ink.opacity(0.8)))
    }

    private func drawTesseract(in context: inout GraphicsContext, center: CGPoint, side: Double) {
        do {
            let points = Self.vertices.map { Self.project($0, center: center, radius: side * 0.27) }
            var near = Path(), far = Path()
            for i in 0..<16 { for j in (i + 1)..<16 where (i ^ j).nonzeroBitCount == 1 {
                // Edges along the fourth axis join the inner cube to the outer one and draw dim, as on Home.
                var edge = Path(); edge.move(to: points[i]); edge.addLine(to: points[j])
                if (i ^ j) == 8 { far.addPath(edge) } else { near.addPath(edge) }
            } }
            context.stroke(far, with: .color(colors.wireDim), lineWidth: 0.8)
            context.stroke(near, with: .color(colors.wire), lineWidth: 1)
        }
    }

    /// The sixteen corners of the unit tesseract, each coordinate ±1; bit k of the index sets axis k (x, y, z, w).
    static let vertices: [[Double]] = (0..<16).map { i in (0..<4).map { (i >> $0) & 1 == 1 ? 1 : -1 } }

    /// Home's settled pose (a 0.4 turn in x–w, 0.9 in y–z), seen in perspective from w and then from z.
    static func project(_ p: [Double], center: CGPoint, radius: Double) -> CGPoint {
        let a = 0.4, b = 0.9
        let x1 = p[0] * cos(a) - p[3] * sin(a), w1 = p[0] * sin(a) + p[3] * cos(a)
        let y1 = p[1] * cos(b) - p[2] * sin(b), z1 = p[1] * sin(b) + p[2] * cos(b)
        let k4 = 2.6 / (2.6 - w1 * 0.55), k3 = 3.4 / (3.4 - z1 * k4 * 0.5)
        return CGPoint(x: center.x + x1 * k4 * k3 * radius, y: center.y + y1 * k4 * k3 * radius)
    }
}
