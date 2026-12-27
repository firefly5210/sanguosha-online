export class GameAbortedError extends Error {
  public readonly reason: string;

  constructor(reason = 'Game aborted') {
    super(reason);
    this.name = 'GameAbortedError';
    this.reason = reason;
  }
}

export class GameVictoryError extends Error {
  constructor() {
    super('Game ended with victory');
    this.name = 'GameVictoryError';
  }
}

export class IllegalActionError extends Error {
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'IllegalActionError';
    this.code = code;
  }
}
