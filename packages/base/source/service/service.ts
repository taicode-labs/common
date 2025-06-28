/** */
export abstract class Service {
  public abstract inited: boolean
  public abstract init(): Promise<boolean>
}
