/** */
export abstract class InitializableService {
  public abstract inited: boolean
  public abstract init(): Promise<boolean>
}
