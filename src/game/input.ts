import { InputBit, type FrameInput, type PlayerSlot } from "./types";

const KEYBOARD_MAP: Record<PlayerSlot, Record<string, number>> = {
  0: {
    KeyA: InputBit.Left,
    KeyD: InputBit.Right,
    KeyW: InputBit.Up,
    KeyS: InputBit.Down,
    Space: InputBit.Jump,
    KeyF: InputBit.Attack,
    KeyG: InputBit.Special,
    KeyH: InputBit.Dodge,
  },
  1: {
    ArrowLeft: InputBit.Left,
    ArrowRight: InputBit.Right,
    ArrowUp: InputBit.Up,
    ArrowDown: InputBit.Down,
    Enter: InputBit.Jump,
    KeyJ: InputBit.Attack,
    KeyK: InputBit.Special,
    KeyL: InputBit.Dodge,
  },
};

export class InputManager {
  private keys = new Set<string>();
  private previous: [number, number] = [0, 0];
  private active = false;

  constructor() {
    window.addEventListener("keydown", this.onKeyDown, { passive: false });
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.reset);
  }

  setActive(active: boolean): void {
    this.active = active;
    if (!active) this.reset();
  }

  sample(slot: PlayerSlot): FrameInput {
    if (!this.active) return { bits: 0, pressed: 0 };
    const keyboard = KEYBOARD_MAP[slot];
    let bits = 0;
    for (const [code, bit] of Object.entries(keyboard)) {
      if (this.keys.has(code)) bits |= bit;
    }
    bits |= this.gamepadBits(slot);
    const pressed = bits & ~this.previous[slot];
    this.previous[slot] = bits;
    return { bits, pressed };
  }

  destroy(): void {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.reset);
  }

  reset = (): void => {
    this.keys.clear();
    this.previous = [0, 0];
  };

  private onKeyDown = (event: KeyboardEvent): void => {
    if (!this.active) return;
    if (Object.prototype.hasOwnProperty.call(KEYBOARD_MAP[0], event.code) || Object.prototype.hasOwnProperty.call(KEYBOARD_MAP[1], event.code)) {
      event.preventDefault();
      this.keys.add(event.code);
    }
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.code);
  };

  private gamepadBits(slot: PlayerSlot): number {
    const pad = navigator.getGamepads?.()[slot];
    if (!pad) return 0;
    let bits = 0;
    const x = pad.axes[0] ?? 0;
    const y = pad.axes[1] ?? 0;
    if (x < -0.35 || pad.buttons[14]?.pressed) bits |= InputBit.Left;
    if (x > 0.35 || pad.buttons[15]?.pressed) bits |= InputBit.Right;
    if (y < -0.35 || pad.buttons[12]?.pressed) bits |= InputBit.Up;
    if (y > 0.35 || pad.buttons[13]?.pressed) bits |= InputBit.Down;
    if (pad.buttons[0]?.pressed) bits |= InputBit.Jump;
    if (pad.buttons[2]?.pressed) bits |= InputBit.Attack;
    if (pad.buttons[1]?.pressed) bits |= InputBit.Special;
    if (pad.buttons[4]?.pressed || pad.buttons[5]?.pressed || pad.buttons[6]?.pressed || pad.buttons[7]?.pressed) bits |= InputBit.Dodge;
    return bits;
  }
}
