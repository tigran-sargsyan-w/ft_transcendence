import { Injectable } from '@nestjs/common';
import { Subject } from 'rxjs';

export type DirectMessageView = {
  id: string;
  senderId: string;
  recipientId: string;
  clientMessageId: string;
  content: string;
  createdAt: Date;
};

@Injectable()
export class MessagingEvents {
  private readonly changes = new Subject<DirectMessageView>();
  readonly changes$ = this.changes.asObservable();

  created(message: DirectMessageView) {
    this.changes.next(message);
  }
}
