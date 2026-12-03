#include "TestPlatform.h"
#include "../../src/addons/dispenser/DispenserAddon.h"
#include <cassert>
#include <iostream>

void send(DispenserAddon &addon, const String &line, CommandSource source = CommandSource::USB) {
  assert(addon.handleCommand(line, source, "button-test"));
}
int main() {
  Preferences::records.clear(); testNow = 0;
  EventBus events; DispenserAddon addon(events); addon.begin();
  send(addon, "ButtonPin:13"); assert(testModes[13] == OUTPUT && testLevels[13] == LOW);
  DispenserAddon reboot(events); reboot.begin(); assert(testLevels[13] == LOW);
  send(reboot, "ButtonHold:first"); assert(testLevels[13] == HIGH && reboot.isBusy());
  for (unsigned i = 0; i < 3000; ++i) {
    testNow += 500; send(reboot, "ButtonHold:first"); reboot.service(); assert(testLevels[13] == HIGH);
  }
  send(reboot, "ButtonRelease:first", CommandSource::BLE); assert(testLevels[13] == HIGH);
  send(reboot, "ButtonRelease:first"); send(reboot, "ButtonHold:first"); assert(testLevels[13] == LOW);
  send(reboot, "ButtonHold:second"); send(reboot, "ButtonRelease:second");
  send(reboot, "ButtonRelease:first"); send(reboot, "ButtonHold:second"); assert(testLevels[13] == LOW);
  send(reboot, "ButtonRelease:early"); send(reboot, "ButtonHold:early"); assert(testLevels[13] == LOW);
  send(reboot, "ButtonHold:expiry"); testNow += 1000; reboot.service(); assert(testLevels[13] == LOW);
  send(reboot, "ButtonHold:expiry"); assert(testLevels[13] == LOW);
  for (const String &bad : {String("ButtonPin:") + String(AppConfig::PIN_DISPENSER),
      String("ButtonPin:0"), String("ButtonPin:49"), String("ButtonPin:-1"), String("ButtonPin:9999999999")})
    send(reboot, bad);
  send(reboot, "ButtonHold:still13"); assert(testLevels[13] == HIGH);
  reboot.stopAll(CommandSource::USB, "stop"); assert(testLevels[13] == LOW);
  send(reboot, "ButtonHold:still13"); assert(testLevels[13] == LOW);
  testNow = UINT32_MAX - 500; send(reboot, "ButtonHold:wrap");
  testNow = 498; reboot.service(); assert(testLevels[13] == HIGH);
  testNow = 499; reboot.service(); assert(testLevels[13] == LOW);
  send(reboot, "ButtonPin:14"); assert(testModes[13] == INPUT && testLevels[13] == LOW);
  send(reboot, "ButtonHold:moved"); assert(testLevels[14] == HIGH);
  send(reboot, "Disarm"); assert(testLevels[14] == LOW);
  send(reboot, "ButtonPin:OFF"); assert(testModes[14] == INPUT && testLevels[14] == LOW);
  DispenserAddon disabled(events); disabled.begin(); send(disabled, "ButtonHold:disabled");
  assert(!disabled.hasActiveOutput());
  const String outputs = String("DispenserOutputs:") + String(AppConfig::PIN_DISPENSER);
  send(disabled, outputs + ",13"); send(disabled, "PayloadProfileSave:uses13");
  send(disabled, outputs); send(disabled, "ButtonPin:13");
  send(disabled, "ButtonHold:profile-conflict"); assert(!disabled.hasActiveOutput());
  std::cout << "PASS board GPIO button: 25-minute hold, ownership, release races, lease, pin guards, persistence, stop, rollover\n";
}
