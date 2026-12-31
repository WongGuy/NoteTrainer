// The detector module's exports (crates/dsp-wasm), as the worklet and the replays call them.

export interface DspExports {
  memory: WebAssembly.Memory;
  nt_param_count(): number;
  nt_params_ptr(): number;
  nt_init(sr: number): void;
  nt_apply_params(): void;
  nt_chords_ptr(): number;
  nt_chords_capacity(): number;
  nt_set_chords(id: number, n: number): void;
  nt_input_ptr(): number;
  nt_input_capacity(): number;
  nt_events_ptr(): number;
  nt_event_stride(): number;
  nt_process(n: number): number;
  nt_take_peak(): number;
  nt_level_db(): number;
  nt_frame_pos(): number;
  nt_scope_ptr(): number;
  nt_scope_len(): number;
  nt_scope_count(): number;
  nt_scope_hop_frames(): number;
}
