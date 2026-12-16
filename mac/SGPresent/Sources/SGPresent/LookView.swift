#if os(macOS)
import AppKit
import SGPresentCore
import SwiftUI

/// How slides look: font, size, colors, background picture and position.
struct LookView: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        HStack(alignment: .top, spacing: 0) {
            Form {
                Picker("Font", selection: $model.look.font) {
                    ForEach(Look.fonts, id: \.self) { Text($0).tag($0) }
                }
                Picker("Weight", selection: $model.look.weight) {
                    ForEach(Look.weights, id: \.0) { Text($0.1).tag($0.0) }
                }
                LabeledContent("Largest text size") {
                    HStack {
                        Slider(value: $model.look.size, in: 48...160, step: 2)
                        Text("\(Int(model.look.size))").monospacedDigit().frame(width: 36, alignment: .trailing)
                    }
                }
                ColorPicker("Text color", selection: colorBinding(\.color), supportsOpacity: false)
                ColorPicker("Background color", selection: colorBinding(\.background), supportsOpacity: false)
                LabeledContent("Background picture") {
                    HStack {
                        Button(model.look.image.isEmpty ? "Choose…" : "Change…") { model.chooseBackground() }
                        if !model.look.image.isEmpty {
                            Button("Remove") { model.clearBackground() }
                        }
                    }
                }
                LabeledContent("Darken picture") {
                    Slider(value: $model.look.dim, in: 0...0.8, step: 0.05)
                }
                .disabled(model.look.image.isEmpty)
                Toggle("Text shadow", isOn: $model.look.shadow)
                Toggle("All capitals", isOn: $model.look.uppercase)
                Picker("Position", selection: $model.look.position) {
                    Text("Middle of the screen").tag(Look.Position.middle)
                    Text("Lower third (livestream)").tag(Look.Position.lower)
                }
                Button("Reset to default") { model.resetLook() }
            }
            .formStyle(.grouped)
            .frame(width: 420)
            VStack {
                SlideView(text: "Amazing grace how sweet the sound\nThat saved a wretch like me", look: model.look, background: model.backgroundImage)
                    .aspectRatio(16 / 9, contentMode: .fit)
                    .clipShape(RoundedRectangle(cornerRadius: 6))
                    .shadow(radius: 4)
                Text("Longer slides get smaller text so every line fits.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                Spacer()
            }
            .padding(24)
            .frame(maxWidth: .infinity)
        }
    }

    private func colorBinding(_ key: WritableKeyPath<Look, String>) -> Binding<Color> {
        Binding(get: { Color(hex: model.look[keyPath: key]) }, set: { model.look[keyPath: key] = $0.hex })
    }
}
#endif
