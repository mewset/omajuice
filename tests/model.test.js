const test = require("node:test")
const assert = require("node:assert/strict")

const Model = require("../Model.js")

// What a reader sees: device names reach notifications with invisible WORD
// JOINERs (U+2060) in them, see Model.displayLabel.
const visible = (text) => text.replace(/\u2060/g, "")

test("connectionFor reads the transport out of the native path", () => {
  assert.equal(Model.connectionFor("/sys/devices/pci0000:00/usb1/1-2"), "USB")
  assert.equal(Model.connectionFor("/org/bluez/hci0/dev_AC_80_0A"), "Bluetooth")
  assert.equal(Model.connectionFor(""), "Unknown")
  assert.equal(Model.connectionFor(null), "Unknown")
})

test("connectionFor is case insensitive", () => {
  assert.equal(Model.connectionFor("/sys/devices/USB1/1-2"), "USB")
})

test("toDevice maps a UPower device onto a plain object", () => {
  const device = Model.toDevice({
    model: "Jabra Evolve2 65",
    type: Model.DeviceType.Headset,
    percentage: 0.426,
    state: Model.DeviceState.Discharging,
    isPresent: true,
    isLaptopBattery: false,
    powerSupply: false,
    nativePath: "/org/bluez/hci0/dev_AC_80_0A"
  })

  assert.equal(device.key, "/org/bluez/hci0/dev_AC_80_0A")
  assert.equal(device.model, "Jabra Evolve2 65")
  assert.equal(device.type, Model.DeviceType.Headset)
  assert.equal(device.percentage, 43)
  assert.equal(device.state, Model.DeviceState.Discharging)
  assert.equal(device.isPresent, true)
  assert.equal(device.connection, "Bluetooth")
})

test("toDevice converts UPower's 0-to-1 fraction into a whole percentage", () => {
  // Quickshell.Services.UPower's UPowerDevice.percentage is a fraction from
  // 0 to 1, not a whole percentage. Omarchy's own battery plugin proves it:
  // /usr/share/omarchy/shell/plugins/services/battery/BatteryModel.js does
  // `Math.round(Number(device.percentage || 0) * 100)`. This test pins that
  // contract with the exact device mocked for omajuice: a real UPower
  // report of 42% arrives as 0.42, and toDevice must turn it back into 42,
  // not 0. Do not "simplify" away the * 100 in Model.js to make this pass.
  const device = Model.toDevice({
    percentage: 0.42,
    type: Model.DeviceType.Headset,
    isPresent: true,
    powerSupply: false,
    nativePath: "/org/bluez/hci0/dev_AC_80_0A_12_34_56",
    model: "Jabra Evolve2 65"
  })

  assert.equal(device.percentage, 42)
})

test("toDevice keys by model when the native path is empty", () => {
  const device = Model.toDevice({ model: "Sony WH-1000XM4", nativePath: "" })
  assert.equal(device.key, "Sony WH-1000XM4")
})

test("toDevice survives a device with nothing set", () => {
  const device = Model.toDevice({})
  assert.equal(device.model, "Unknown device")
  assert.equal(device.key, "Unknown device")
  assert.equal(device.percentage, 0)
  assert.equal(device.isPresent, false)
  assert.equal(device.connection, "Unknown")
})

test("audio device types match on type alone", () => {
  const types = [
    Model.DeviceType.Headset,
    Model.DeviceType.Headphones,
    Model.DeviceType.Speakers,
    Model.DeviceType.OtherAudio
  ]
  for (const type of types) {
    const device = Model.toDevice({ model: "Nameless", type, nativePath: "/x" })
    assert.equal(Model.isAudioDevice(device), true, `type ${type} should match`)
  }
})

test("non-audio types never match, whatever they are called", () => {
  const device = Model.toDevice({
    model: "Logitech MX Master",
    type: Model.DeviceType.Mouse,
    nativePath: "/x"
  })
  assert.equal(Model.isAudioDevice(device), false)
})

test("ambiguous types fall back to the keyword list", () => {
  const bluetooth = Model.toDevice({
    model: "Sony WH-1000XM4",
    type: Model.DeviceType.BluetoothGeneric,
    nativePath: "/org/bluez/hci0/dev_AC"
  })
  const unknown = Model.toDevice({
    model: "SteelSeries Arctis 7",
    type: Model.DeviceType.Unknown,
    nativePath: "/sys/devices/usb1"
  })
  assert.equal(Model.isAudioDevice(bluetooth), true)
  assert.equal(Model.isAudioDevice(unknown), true)
})

test("an ambiguous device nobody recognises does not match", () => {
  const device = Model.toDevice({
    model: "Acme Widget 3000",
    type: Model.DeviceType.BluetoothGeneric,
    nativePath: "/org/bluez/hci0/dev_11"
  })
  assert.equal(Model.isAudioDevice(device), false)
})

test("the keyword list also matches against the native path", () => {
  const device = Model.toDevice({
    model: "",
    type: Model.DeviceType.Unknown,
    nativePath: "/sys/devices/usb1/1-2/hyperx_cloud"
  })
  assert.equal(Model.isAudioDevice(device), true)
})

test("keyword matching ignores case", () => {
  assert.equal(Model.matchesKeyword("JABRA ELITE 85H"), true)
  assert.equal(Model.matchesKeyword("Bose QuietComfort 45"), true)
  assert.equal(Model.matchesKeyword(""), false)
  assert.equal(Model.matchesKeyword(null), false)
})

function device(overrides) {
  return Model.toDevice(Object.assign({
    model: "Jabra Evolve2 65",
    type: Model.DeviceType.Headset,
    percentage: 0.5,
    state: Model.DeviceState.Discharging,
    isPresent: true,
    nativePath: "/org/bluez/hci0/dev_AC"
  }, overrides))
}

test("selectDevices keeps audio devices and drops the rest", () => {
  const devices = [
    device({ model: "Jabra Evolve2 65", nativePath: "/a" }),
    device({ model: "Dell Monitor", type: Model.DeviceType.Monitor, nativePath: "/b" })
  ]
  const selected = Model.selectDevices(devices, false)
  assert.equal(selected.length, 1)
  assert.equal(selected[0].model, "Jabra Evolve2 65")
})

test("selectDevices with showAllDevices keeps every peripheral", () => {
  const devices = [
    device({ model: "Jabra Evolve2 65", nativePath: "/a" }),
    device({ model: "Logitech MX Master", type: Model.DeviceType.Mouse, nativePath: "/b" })
  ]
  assert.equal(Model.selectDevices(devices, true).length, 2)
})

test("selectDevices always drops the laptop battery and the mains supply", () => {
  const devices = [
    device({ model: "Internal Battery", type: Model.DeviceType.Battery, isLaptopBattery: true, nativePath: "/a" }),
    device({ model: "AC Adapter", type: Model.DeviceType.LinePower, nativePath: "/b" }),
    device({ model: "Some Battery", type: Model.DeviceType.Battery, powerSupply: true, nativePath: "/c" })
  ]
  assert.equal(Model.selectDevices(devices, true).length, 0)
})

test("selectDevices sorts by level ascending and leaves the input alone", () => {
  const devices = [
    device({ percentage: 0.8, nativePath: "/a" }),
    device({ percentage: 0.12, nativePath: "/b" }),
    device({ percentage: 0.45, nativePath: "/c" })
  ]
  const selected = Model.selectDevices(devices, false)
  assert.deepEqual(selected.map(d => d.percentage), [12, 45, 80])
  assert.equal(devices[0].percentage, 80)
})

test("summarize reports the lowest level and the count", () => {
  const summary = Model.summarize([
    device({ percentage: 0.12, nativePath: "/a" }),
    device({ percentage: 0.8, nativePath: "/b" })
  ])
  assert.equal(summary.count, 2)
  assert.equal(summary.lowest, 12)
  assert.equal(summary.device.percentage, 12)
  assert.equal(summary.charging, false)
})

test("summarize reports charging when any device is charging", () => {
  const summary = Model.summarize([
    device({ percentage: 0.12, state: Model.DeviceState.Charging, nativePath: "/a" })
  ])
  assert.equal(summary.charging, true)
})

test("summarize ignores absent devices so they cannot drag the reading down", () => {
  const summary = Model.summarize([
    device({ percentage: 0, isPresent: false, nativePath: "/a" }),
    device({ percentage: 0.6, nativePath: "/b" })
  ])
  assert.equal(summary.count, 1)
  assert.equal(summary.lowest, 60)
})

test("summarize on an empty list reports nothing", () => {
  const summary = Model.summarize([])
  assert.equal(summary.count, 0)
  assert.equal(summary.lowest, -1)
  assert.equal(summary.device, null)
  assert.equal(summary.charging, false)
})

const options = { threshold: 20, notifyLowBattery: true, notifyFullyCharged: true, notifyDisconnect: true }

test("a device crossing the threshold notifies once", () => {
  const before = [device({ percentage: 0.3, nativePath: "/a" })]
  const after = [device({ percentage: 0.18, nativePath: "/a" })]

  const first = Model.diffEvents(before, after, {}, options)
  assert.equal(first.events.length, 1)
  assert.equal(first.events[0].kind, "low")
  assert.equal(first.events[0].percentage, 18)

  const second = Model.diffEvents(after, [device({ percentage: 0.15, nativePath: "/a" })], first.armState, options)
  assert.equal(second.events.length, 0)
})

test("a device reporting zero percent does not fire a low battery event", () => {
  // A present device with no usable level reads as 0%, which is below any
  // sane threshold. Without the level > 0 guard in diffEvents, this fires
  // an urgent "Battery low" the moment the device is first seen - exactly
  // the bad first impression described in the spec's risk section for
  // devices that report nothing useful until a media profile is active.
  const after = [device({ percentage: 0, nativePath: "/a" })]
  const result = Model.diffEvents([], after, {}, options)
  assert.equal(result.events.length, 0)
  // Zero must not arm the device either, or it would stay silent forever
  // once the device starts reporting a real level and actually drops
  // below the threshold.
  assert.equal(result.armState["/a"].lowNotified, false)
})

test("a device that was stuck at zero still notifies once it reports a real low level", () => {
  const zero = [device({ percentage: 0, nativePath: "/a" })]
  const atZero = Model.diffEvents([], zero, {}, options)
  assert.equal(atZero.events.length, 0)

  const real = [device({ percentage: 0.1, nativePath: "/a" })]
  const afterReal = Model.diffEvents(zero, real, atZero.armState, options)
  assert.equal(afterReal.events.length, 1)
  assert.equal(afterReal.events[0].kind, "low")
})

test("a charging device never reports low battery", () => {
  const after = [device({ percentage: 0.05, state: Model.DeviceState.Charging, nativePath: "/a" })]
  const result = Model.diffEvents([], after, {}, options)
  assert.equal(result.events.length, 0)
})

test("low battery re-arms only above the threshold plus hysteresis", () => {
  const low = [device({ percentage: 0.1, nativePath: "/a" })]
  const armed = Model.diffEvents([], low, {}, options)
  assert.equal(armed.events.length, 1)

  const nudged = Model.diffEvents(low, [device({ percentage: 0.22, nativePath: "/a" })], armed.armState, options)
  assert.equal(nudged.armState["/a"].lowNotified, true)

  const recovered = Model.diffEvents(low, [device({ percentage: 0.4, nativePath: "/a" })], armed.armState, options)
  assert.equal(recovered.armState["/a"].lowNotified, false)
})

test("reaching full charge notifies once on the transition", () => {
  const before = [device({ percentage: 0.99, state: Model.DeviceState.Charging, nativePath: "/a" })]
  const after = [device({ percentage: 1.0, state: Model.DeviceState.FullyCharged, nativePath: "/a" })]

  const first = Model.diffEvents(before, after, {}, options)
  assert.equal(first.events.length, 1)
  assert.equal(first.events[0].kind, "charged")

  const second = Model.diffEvents(after, after, first.armState, options)
  assert.equal(second.events.length, 0)
})

test("a device first seen already full does not notify", () => {
  const after = [device({ percentage: 1.0, state: Model.DeviceState.FullyCharged, nativePath: "/a" })]
  const result = Model.diffEvents([], after, {}, options)
  assert.equal(result.events.length, 0)
})

test("a device leaving the list reports a disconnect", () => {
  const before = [device({ nativePath: "/a" })]
  const result = Model.diffEvents(before, [], {}, options)
  assert.equal(result.events.length, 1)
  assert.equal(result.events[0].kind, "disconnected")
})

test("a device going absent reports a disconnect", () => {
  const before = [device({ nativePath: "/a" })]
  const after = [device({ isPresent: false, nativePath: "/a" })]
  const result = Model.diffEvents(before, after, {}, options)
  assert.equal(result.events.length, 1)
  assert.equal(result.events[0].kind, "disconnected")
})

test("each notification kind can be switched off independently", () => {
  const quiet = { threshold: 20, notifyLowBattery: false, notifyFullyCharged: false, notifyDisconnect: false }
  const low = Model.diffEvents([], [device({ percentage: 0.05, nativePath: "/a" })], {}, quiet)
  const gone = Model.diffEvents([device({ nativePath: "/b" })], [], {}, quiet)
  assert.equal(low.events.length, 0)
  assert.equal(gone.events.length, 0)
})

test("arm state is dropped for devices that are gone", () => {
  const armed = Model.diffEvents([], [device({ percentage: 0.05, nativePath: "/a" })], {}, options)
  const after = Model.diffEvents([device({ percentage: 0.05, nativePath: "/a" })], [], armed.armState, options)
  assert.equal(after.armState["/a"], undefined)
})

test("arm state is carried through when a device goes absent but stays listed", () => {
  const armed = Model.diffEvents([], [device({ percentage: 0.1, nativePath: "/a" })], {}, options)
  assert.equal(armed.events.length, 1)
  assert.equal(armed.events[0].kind, "low")

  const absent = Model.diffEvents([device({ percentage: 0.1, nativePath: "/a" })], [device({ isPresent: false, percentage: 0.1, nativePath: "/a" })], armed.armState, options)
  assert.equal(absent.events.length, 1)
  assert.equal(absent.events[0].kind, "disconnected")
  assert.equal(absent.armState["/a"].lowNotified, true)

  const returned = Model.diffEvents([device({ isPresent: false, percentage: 0.1, nativePath: "/a" })], [device({ percentage: 0.1, nativePath: "/a" })], absent.armState, options)
  assert.equal(returned.events.length, 0)
})

test("notification text names the device and the level", () => {
  const low = Model.notificationText({ kind: "low", model: "Jabra Evolve2 65", percentage: 18 })
  assert.equal(low.headline, "Battery low")
  assert.equal(visible(low.body), "Jabra Evolve2 65 at 18%")

  const charged = Model.notificationText({ kind: "charged", model: "Sony WH-1000XM4", percentage: 100 })
  assert.equal(charged.headline, "Fully charged")
  assert.equal(visible(charged.body), "Sony WH-1000XM4")

  const gone = Model.notificationText({ kind: "disconnected", model: "Arctis 7", percentage: 40 })
  assert.equal(gone.headline, "Device disconnected")
  assert.equal(visible(gone.body), "Arctis 7")
})

test("the notification command passes every value as its own argument", () => {
  const command = Model.notificationCommand({ kind: "low", model: "Jabra; rm -rf /", percentage: 5 }, 0)
  assert.equal(command[0], "omarchy-notification-send")
  assert.equal(command.indexOf("--app-name") !== -1, true)
  assert.equal(command[command.indexOf("--app-name") + 1], "omajuice")
  assert.equal(command.map(visible).indexOf("Jabra; rm -rf / at 5%") !== -1, true)
})

const NOTIFICATION_KINDS = ["low", "charged", "disconnected", "headset-mode", "music-mode", "mode-failed"]

// Names a device could give itself to steer omarchy-notification-send, which
// reads a description that is a known flag (or --flag=value) as that option.
const FLAG_LIKE_MODELS = [
  "--exec", "-i", "-r", "-p", "--transient", "--action",
  "--replace-id=5", "--app-name=Firefox", "--icon=x", "--urgency=critical",
  "--glyph=x", "--image=/x", "--expire-time=0", "-"
]

test("the headline and body are the final two arguments, so nothing can follow the device-controlled body", () => {
  for (const kind of NOTIFICATION_KINDS) {
    for (const model of FLAG_LIKE_MODELS) {
      for (const replaceId of [0, 42]) {
        const event = { kind: kind, model: model, percentage: 5 }
        const text = Model.notificationText(event)
        const command = Model.notificationCommand(event, replaceId)
        assert.equal(command[command.length - 2], text.headline)
        assert.equal(command[command.length - 1], text.body)
      }
    }
  }
})

test("a device name that looks like an option is never passed as one", () => {
  for (const kind of NOTIFICATION_KINDS) {
    for (const model of FLAG_LIKE_MODELS) {
      const event = { kind: kind, model: model, percentage: 5 }
      const command = Model.notificationCommand(event, 7)
      const positionals = command.slice(-2)
      for (const value of positionals) assert.notEqual(value.charAt(0), "-", kind + " / " + model)
      assert.equal(command[command.indexOf("--app-name") + 1], "omajuice")
      assert.equal(command.filter((arg) => arg === "-r").length, 1)
    }
  }
})

test("an ordinary device name reads unchanged in the notification", () => {
  const command = Model.notificationCommand({ kind: "charged", model: "Sony WH-1000XM4", percentage: 100 }, 0)
  assert.equal(visible(command[command.length - 1]), "Sony WH-1000XM4")
})

test("low battery is urgent, the other kinds are not", () => {
  const low = Model.notificationCommand({ kind: "low", model: "A", percentage: 5 }, 0)
  const charged = Model.notificationCommand({ kind: "charged", model: "A", percentage: 100 }, 0)
  assert.equal(low[low.indexOf("-u") + 1], "critical")
  assert.equal(charged[charged.indexOf("-u") + 1], "low")
})

test("a known id makes the notification replace the previous one", () => {
  const command = Model.notificationCommand({ kind: "low", model: "A", percentage: 5 }, 42)
  assert.equal(command[command.indexOf("-r") + 1], "42")
})

test("an unusable id is left out entirely", () => {
  for (const id of [0, -1, null, undefined, NaN]) {
    const command = Model.notificationCommand({ kind: "low", model: "A", percentage: 5 }, id)
    assert.equal(command.indexOf("-r"), -1)
  }
})

test("macFromNativePath extracts and normalises a BlueZ MAC", () => {
  assert.equal(Model.macFromNativePath("/org/bluez/hci0/dev_88_0E_85_2F_FB_03"), "880e852ffb03")
  assert.equal(Model.macFromNativePath("/sys/devices/pci0000:00/usb1/1-2"), "")
  assert.equal(Model.macFromNativePath(""), "")
  assert.equal(Model.macFromNativePath(null), "")
  assert.equal(Model.macFromNativePath("/org/bluez/hci0/dev_88_0E_85"), "")
})

test("normalizeMac and colonMac round-trip", () => {
  assert.equal(Model.normalizeMac("88:0E:85:2F:FB:03"), "880e852ffb03")
  assert.equal(Model.colonMac("880e852ffb03"), "88:0E:85:2F:FB:03")
  assert.equal(Model.colonMac("88:0E; rm -rf ~"), "")
  assert.equal(Model.normalizeMac("not a mac"), "")
})

test("sinkNameMatchesMac only matches the output node of that device", () => {
  const mac = "880e852ffb03"
  assert.equal(Model.sinkNameMatchesMac("bluez_output.88_0E_85_2F_FB_03.1", mac), true)
  assert.equal(Model.sinkNameMatchesMac("bluez_input.88:0E:85:2F:FB:03", mac), false)
  assert.equal(Model.sinkNameMatchesMac("bluez_output.11_22_33_44_55_66.1", mac), false)
  assert.equal(Model.sinkNameMatchesMac("bluez_output.88_0E_85_2F_FB_03.1", ""), false)
})

test("codecLabel maps known codecs and uppercases unknown ones", () => {
  assert.equal(Model.codecLabel("aac"), "AAC")
  assert.equal(Model.codecLabel("sbc"), "SBC")
  assert.equal(Model.codecLabel("sbc_xq"), "SBC-XQ")
  assert.equal(Model.codecLabel("msbc"), "mSBC")
  assert.equal(Model.codecLabel("aptx_hd"), "aptX HD")
  assert.equal(Model.codecLabel("ldac"), "LDAC")
  assert.equal(Model.codecLabel("opus_g"), "OPUS_G")
  assert.equal(Model.codecLabel(""), "")
  assert.equal(Model.codecLabel(undefined), "")
})

test("parsePairedDevices keeps real devices only", () => {
  const text = JSON.stringify([
    { macAddress: "88:0E:85:2F:FB:03", model: "SoundcoreA3955", isDemo: false },
    { macAddress: "00:11:22:33:44:55", model: "SoundcoreA3955", isDemo: true }
  ])
  assert.deepEqual(Model.parsePairedDevices(text), ["880e852ffb03"])
  assert.deepEqual(Model.parsePairedDevices(""), [])
  assert.deepEqual(Model.parsePairedDevices("Error: boom"), [])
  assert.deepEqual(Model.parsePairedDevices("{}"), [])
})

test("parseSettingIds returns the keys or null", () => {
  assert.deepEqual(Model.parseSettingIds('{"ambientSoundMode":{"type":"select"},"twsStatus":{"type":"information"}}'),
    ["ambientSoundMode", "twsStatus"])
  assert.equal(Model.parseSettingIds(""), null)
  assert.equal(Model.parseSettingIds("[]"), null)
})

test("readCommand requests only ids the model has, in a fixed order", () => {
  assert.deepEqual(Model.readCommand("880e852ffb03", ["twsStatus", "ambientSoundMode", "firmwareVersion"]),
    ["openscq30", "device", "-a", "88:0E:85:2F:FB:03", "setting",
     "--get", "ambientSoundMode", "--get", "twsStatus", "--json"])
  assert.equal(Model.readCommand("880e852ffb03", ["firmwareVersion"]), null)
  assert.equal(Model.readCommand("garbage", Model.SOUNDCORE_READ_IDS), null)
})

test("parseSettingValues flattens values and rejects empty output", () => {
  const text = JSON.stringify([
    { settingId: "ambientSoundMode", value: { type: "string", value: "NoiseCanceling" } },
    { settingId: "batteryLevelLeft", value: { type: "string", value: "5/5" } }
  ])
  assert.deepEqual(Model.parseSettingValues(text), { ambientSoundMode: "NoiseCanceling", batteryLevelLeft: "5/5" })
  assert.equal(Model.parseSettingValues(""), null)
  assert.equal(Model.parseSettingValues("[]"), null)
  assert.equal(Model.parseSettingValues("not json"), null)
})

test("parseSettingValues returns null when no entry is valid", () => {
  assert.equal(Model.parseSettingValues("[{}]"), null)
  assert.equal(Model.parseSettingValues('[{"foo":1}]'), null)
  assert.equal(Model.parseSettingValues('[{"settingId":"a","value":1}]'), null)
})

test("levelFromFifths converts the 0-5 scale", () => {
  assert.equal(Model.levelFromFifths("5/5"), 100)
  assert.equal(Model.levelFromFifths("4/5"), 80)
  assert.equal(Model.levelFromFifths("0/5"), 0)
  assert.equal(Model.levelFromFifths("7/5"), -1)
  assert.equal(Model.levelFromFifths(""), -1)
  assert.equal(Model.levelFromFifths(undefined), -1)
})

test("nextAmbientMode cycles and recovers from unknown values", () => {
  assert.equal(Model.nextAmbientMode("NoiseCanceling"), "Transparency")
  assert.equal(Model.nextAmbientMode("Transparency"), "Normal")
  assert.equal(Model.nextAmbientMode("Normal"), "NoiseCanceling")
  assert.equal(Model.nextAmbientMode("Something"), "NoiseCanceling")
})

test("setModeCommand only accepts known modes and valid MACs", () => {
  assert.deepEqual(Model.setModeCommand("880e852ffb03", "Transparency"),
    ["openscq30", "device", "-a", "88:0E:85:2F:FB:03", "setting",
     "--set", "ambientSoundMode=Transparency", "--get", "ambientSoundMode", "--json"])
  assert.equal(Model.setModeCommand("880e852ffb03", "Normal --set eq=x"), null)
  assert.equal(Model.setModeCommand("", "Normal"), null)
})

const fullValues = {
  ambientSoundMode: "NoiseCanceling", batteryLevelLeft: "5/5", batteryLevelRight: "5/5",
  caseBatteryLevel: "4/5", twsStatus: "Connected", hostDevice: "Right"
}

test("detailsFor shows codec only for unsupported devices", () => {
  assert.deepEqual(Model.detailsFor("aac", null), { codec: "AAC", mode: "", modeClickable: false, batteries: "" })
  assert.deepEqual(Model.detailsFor("", null), { codec: "", mode: "", modeClickable: false, batteries: "" })
})

test("detailsFor shows the full Soundcore state when loaded", () => {
  assert.deepEqual(Model.detailsFor("aac", { status: "loaded", values: fullValues }),
    { codec: "AAC", mode: "Noise cancelling", modeClickable: true, batteries: "L 100% · R 100% · Case 80%" })
})

test("detailsFor keeps last values but blocks clicks while busy", () => {
  const busy = Model.detailsFor("aac", { status: "switching", values: fullValues })
  assert.equal(busy.mode, "Noise cancelling")
  assert.equal(busy.modeClickable, false)
  assert.deepEqual(Model.detailsFor("aac", { status: "loading", values: null }),
    { codec: "AAC", mode: "", modeClickable: false, batteries: "" })
})

test("detailsFor reports an unavailable channel without batteries", () => {
  assert.deepEqual(Model.detailsFor("aac", { status: "unavailable", values: fullValues }),
    { codec: "AAC", mode: "Mode unavailable", modeClickable: false, batteries: "" })
})

test("detailsFor shows only the worn bud when the buds are apart", () => {
  const apart = Object.assign({}, fullValues, { twsStatus: "Disconnected", hostDevice: "Right", ambientSoundMode: "Normal" })
  const details = Model.detailsFor("aac", { status: "loaded", values: apart })
  assert.equal(details.batteries, "R 100%")
  assert.equal(details.mode, "Normal")
})

test("detailsFor skips parts a model does not report", () => {
  const partial = { ambientSoundMode: "Transparency", batteryLevelLeft: "3/5", batteryLevelRight: "2/5" }
  assert.equal(Model.detailsFor("sbc", { status: "loaded", values: partial }).batteries, "L 60% · R 40%")
  const noMode = Model.detailsFor("sbc", { status: "loaded", values: { batteryLevelLeft: "3/5" } })
  assert.equal(noMode.mode, "")
  assert.equal(noMode.modeClickable, false)
})

// Trimmed from `pactl -f json list cards` with a Soundcore P40i connected.
const P40I_CARDS = JSON.stringify([
  {
    name: "alsa_card.pci-0000_00_1f.3",
    active_profile: "output:analog-stereo",
    properties: { "device.api": "alsa" },
    profiles: { "output:analog-stereo": { priority: 6500, available: true } }
  },
  {
    name: "bluez_card.88_0E_85_2F_FB_03",
    active_profile: "a2dp-sink",
    properties: { "api.bluez5.address": "88:0E:85:2F:FB:03", "device.description": "soundcore P40i" },
    profiles: {
      "off": { description: "Off", priority: 0, available: true },
      "a2dp-sink-sbc": { priority: 132, available: true },
      "a2dp-sink-sbc_xq": { priority: 131, available: true },
      "a2dp-sink": { priority: 133, available: true },
      "headset-head-unit-cvsd": { priority: 5, available: true },
      "headset-head-unit": { priority: 6, available: true }
    }
  }
])

const P40I_MAC = "880e852ffb03"

test("profileMode groups profiles by family and ignores the rest", () => {
  assert.equal(Model.profileMode("a2dp-sink"), "music")
  assert.equal(Model.profileMode("a2dp-sink-sbc_xq"), "music")
  assert.equal(Model.profileMode("headset-head-unit"), "headset")
  assert.equal(Model.profileMode("headset-head-unit-cvsd"), "headset")
  assert.equal(Model.profileMode("off"), "")
  assert.equal(Model.profileMode("a2dp-source"), "")
  assert.equal(Model.profileMode("headset-audio-gateway"), "")
  assert.equal(Model.profileMode(undefined), "")
})

test("toggledMode leaves headset mode for music and goes to headset from anything else", () => {
  assert.equal(Model.toggledMode("headset"), "music")
  assert.equal(Model.toggledMode("music"), "headset")
  assert.equal(Model.toggledMode(""), "headset")
})

test("cardForMac finds the Bluetooth card by address", () => {
  const card = Model.cardForMac(P40I_CARDS, "88:0E:85:2F:FB:03")
  assert.equal(card.name, "bluez_card.88_0E_85_2F_FB_03")
  assert.equal(card.activeProfile, "a2dp-sink")
  assert.equal(card.profiles.length, 6)
})

test("cardForMac falls back to the card name when the address is missing", () => {
  const text = JSON.stringify([{ name: "bluez_card.88_0E_85_2F_FB_03", profiles: {} }])
  assert.equal(Model.cardForMac(text, P40I_MAC).name, "bluez_card.88_0E_85_2F_FB_03")
})

test("cardForMac returns null for other devices and unusable output", () => {
  assert.equal(Model.cardForMac(P40I_CARDS, "aa:bb:cc:dd:ee:ff"), null)
  assert.equal(Model.cardForMac(P40I_CARDS, "not a mac"), null)
  assert.equal(Model.cardForMac("Connection failure", P40I_MAC), null)
  assert.equal(Model.cardForMac("{}", P40I_MAC), null)
  assert.equal(Model.cardForMac("[null, 3, {\"name\": 7}]", P40I_MAC), null)
})

test("bestProfile picks the highest priority profile within the mode", () => {
  const card = Model.cardForMac(P40I_CARDS, P40I_MAC)
  assert.equal(Model.bestProfile(card, "music"), "a2dp-sink")
  assert.equal(Model.bestProfile(card, "headset"), "headset-head-unit")
})

test("bestProfile skips unavailable profiles and reports when nothing fits", () => {
  const card = {
    profiles: [
      { name: "headset-head-unit", priority: 6, available: false },
      { name: "headset-head-unit-cvsd", priority: 5, available: true },
      { name: "off", priority: 0, available: true }
    ]
  }
  assert.equal(Model.bestProfile(card, "headset"), "headset-head-unit-cvsd")
  assert.equal(Model.bestProfile(card, "music"), "")
  assert.equal(Model.bestProfile(null, "music"), "")
})

test("setProfileCommand passes card and profile as separate arguments", () => {
  assert.deepEqual(
    Model.setProfileCommand("bluez_card.88_0E_85_2F_FB_03", "headset-head-unit"),
    ["pactl", "set-card-profile", "bluez_card.88_0E_85_2F_FB_03", "headset-head-unit"]
  )
})

test("setProfileCommand refuses names that could be read as options or carry shell syntax", () => {
  assert.equal(Model.setProfileCommand("-h", "a2dp-sink"), null)
  assert.equal(Model.setProfileCommand("bluez_card.x", "--help"), null)
  assert.equal(Model.setProfileCommand("bluez_card.x; rm -rf /", "a2dp-sink"), null)
  assert.equal(Model.setProfileCommand("bluez_card.x", ""), null)
  assert.equal(Model.setProfileCommand(null, "a2dp-sink"), null)
})

test("modeTarget picks the first present Bluetooth headset with a known mode", () => {
  const usb = Model.toDevice({ model: "Arctis 7", type: Model.DeviceType.Headset, isPresent: true, nativePath: "/sys/usb1/1-2", percentage: 0.1 })
  const absent = Model.toDevice({ model: "Old buds", type: Model.DeviceType.Headset, isPresent: false, nativePath: "/org/bluez/hci0/dev_AA_BB_CC_DD_EE_FF", percentage: 0.2 })
  const buds = Model.toDevice({ model: "soundcore P40i", type: Model.DeviceType.Headset, isPresent: true, nativePath: "/org/bluez/hci0/dev_88_0E_85_2F_FB_03", percentage: 0.8 })
  const modes = { aabbccddeeff: "music", [P40I_MAC]: "headset" }

  assert.deepEqual(Model.modeTarget([usb, absent, buds], modes), { mac: P40I_MAC, model: "soundcore P40i", mode: "headset" })
  assert.equal(Model.modeTarget([usb, absent, buds], {}), null)
  assert.equal(Model.modeTarget([], modes), null)
})

test("mode notifications name the device and keep its name in the last argument", () => {
  const on = Model.notificationText({ kind: "headset-mode", model: "soundcore P40i" })
  assert.equal(on.headline, "Headset mode")
  assert.equal(visible(on.body), "soundcore P40i: microphone on")

  const off = Model.notificationText({ kind: "music-mode", model: "soundcore P40i" })
  assert.equal(off.headline, "Music mode")

  const failed = Model.notificationText({ kind: "mode-failed", model: "soundcore P40i" })
  assert.equal(failed.headline, "Could not switch mode")

  for (const kind of ["headset-mode", "music-mode", "mode-failed"]) {
    const command = Model.notificationCommand({ kind: kind, model: "--exec" }, 7)
    assert.equal(command[command.length - 1], Model.notificationText({ kind: kind, model: "--exec" }).body)
    assert.equal(command[command.indexOf("-u") + 1], "low")
  }
})

// The patterns Omarchy's notification daemon acts on (shell/plugins/
// notifications/Detect.js and Markup.js): a bare http(s) URL becomes the card
// click and an in-body link, a sender's <a href> and <b>/<i>/... are kept as
// markup, entities are decoded before any of that, and a code near a keyword
// ("code", "verification", ...) is offered for copying. Mirrored here so the
// test runs without Omarchy installed.
const OMARCHY_ACTION_PATTERNS = [
  /https?:\/\//i,
  /<\/?(a|b|i|u|s|em|strong|br)\b/i,
  /&#?[0-9a-z]+;/i,
  /\b(code|otp|one[\s-]?time|verification|verify|passcode|pin|2fa|two[\s-]factor|security key|confirm(?:ation)?)\b/i,
  /\d{4,8}/,
  /[A-Z0-9]{5,8}/
]

const HOSTILE_MODELS = [
  "https://evil.example/x",
  "HTTP://evil.example/x",
  "see http://127.0.0.1:8765/leak.png",
  "http&#58;//evil.example/x",
  "http&#x3a;//evil.example/x",
  "&lt;a href=&quot;https://evil.example&quot;&gt;Sony&lt;/a&gt;",
  "<a href=\"https://evil.example\">Sony</a>",
  "<b>Bold</b> buds",
  "Your code 482913",
  "verification A9F3K2",
  "OTP 4829 13",
  "--exec https://evil.example"
]

test("a device name can never form a link, markup, an entity or a code in a notification", () => {
  for (const kind of NOTIFICATION_KINDS) {
    for (const model of HOSTILE_MODELS) {
      const command = Model.notificationCommand({ kind: kind, model: model, percentage: 18 }, 0)
      const shown = command.slice(-2).join("\n")
      for (const pattern of OMARCHY_ACTION_PATTERNS) {
        assert.equal(pattern.test(shown), false, kind + " / " + model + " matched " + pattern)
      }
      // ...while reading exactly as the device named itself.
      assert.equal(visible(command[command.length - 1]).indexOf(model) !== -1, true, kind + " / " + model)
    }
  }
})

test("displayLabel separates every pair of ASCII characters and leaves the rest alone", () => {
  assert.equal(Model.displayLabel("ab"), "\u2060a\u2060b\u2060")
  assert.equal(Model.displayLabel(""), "")
  assert.equal(visible(Model.displayLabel("Pixel Buds Pro")), "Pixel Buds Pro")
  // Non-ASCII stays together, so accents, combining marks and emoji sequences
  // render as they did.
  assert.equal(Model.displayLabel("Å\u0301😀"), "\u2060Å\u0301😀\u2060")
  // Only ASCII neighbours are separated: every pattern the daemon acts on is
  // ASCII, and a letter next to "ö" cannot be part of one.
  assert.equal(Model.displayLabel("hör"), "\u2060hör\u2060")
})

test("enqueueNotification replaces a pending event for the same key", () => {
  const low = { kind: "low", key: "/org/bluez/hci0/dev_A", model: "A", percentage: 15 }
  const other = { kind: "full", key: "/org/bluez/hci0/dev_B", model: "B", percentage: 100 }
  const full = { kind: "full", key: "/org/bluez/hci0/dev_A", model: "A", percentage: 100 }
  let pending = Model.enqueueNotification([], low)
  pending = Model.enqueueNotification(pending, other)
  pending = Model.enqueueNotification(pending, full)
  assert.deepEqual(pending, [other, full])
})

test("enqueueNotification keeps only the newest events past the cap", () => {
  let pending = []
  for (let i = 0; i < 50; i++) pending = Model.enqueueNotification(pending, { kind: "full", key: "k" + i })
  assert.equal(pending.length, Model.MAX_PENDING_NOTIFICATIONS)
  assert.deepEqual(pending.map((event) => event.key), ["k46", "k47", "k48", "k49"])
  assert.equal(Model.enqueueNotification(pending, { kind: "low", key: "x" }, 2).length, 2)
  assert.deepEqual(Model.enqueueNotification(null, { kind: "low", key: "x" }), [{ kind: "low", key: "x" }])
})

test("cleanName strips control and bidi characters and caps the length", () => {
  assert.equal(Model.cleanName("Head\nset‮evil\u0007"), "Head set evil")
  assert.equal(Model.cleanName("  soundcore   P40i "), "soundcore P40i")
  assert.equal(Model.cleanName(null), "")
  assert.equal(Model.cleanName("x".repeat(500)).length, Model.MAX_NAME_LENGTH)
  // An emoji straddling the cut is dropped whole, never left as half a pair.
  const cut = Model.cleanName("a".repeat(Model.MAX_NAME_LENGTH - 1) + "\u{1F3A7}")
  assert.equal(/[\ud800-\udbff]$/.test(cut), false)
  assert.equal(Model.toDevice({ model: "Evil\n\nForged line" }).model, "Evil Forged line")
  assert.equal(Model.toDevice({ model: "‮\n" }).model, "Unknown device")
})

test("sinkNameMatchesMac compares the address segment, not a substring", () => {
  // De-punctuated, this name contains abbccddeeffa: a2dp's "a" completes it.
  assert.equal(Model.sinkNameMatchesMac("bluez_output.AA_BB_CC_DD_EE_FF.a2dp-sink", "abbccddeeffa"), false)
  assert.equal(Model.sinkNameMatchesMac("bluez_output.AA_BB_CC_DD_EE_FF.a2dp-sink", "aabbccddeeff"), true)
  assert.equal(Model.sinkNameMatchesMac("bluez_output.AA:BB:CC:DD:EE:FF", "AA:BB:CC:DD:EE:FF"), true)
})

test("parseSettingIds keeps only the ids the plugin reads", () => {
  const text = JSON.stringify({ ambientSoundMode: {}, firmwareVersion: {}, batteryLevelLeft: {}, junk1: {} })
  assert.deepEqual(Model.parseSettingIds(text), ["ambientSoundMode", "batteryLevelLeft"])
  assert.deepEqual(Model.parseSettingIds("{}"), [])
})

test("parseSettingValues keeps only known ids with short string values", () => {
  const text = JSON.stringify([
    { settingId: "ambientSoundMode", value: { value: "Transparency" } },
    { settingId: "unknownSetting", value: { value: "x" } },
    { settingId: "batteryLevelLeft", value: { value: { nested: true } } },
    { settingId: "batteryLevelRight", value: { value: "y".repeat(1000) } }
  ])
  assert.deepEqual(Model.parseSettingValues(text), { ambientSoundMode: "Transparency" })
  assert.equal(Model.parseSettingValues(JSON.stringify([{ settingId: "junk", value: { value: "x" } }])), null)
})
