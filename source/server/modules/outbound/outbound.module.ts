import { Module } from '@nestjs/common';
import { OutboundController } from './outbound.controller';
import { OutboundService } from './outbound.service';
import { OrderNumberModule } from '../order-number/order-number.module';
import { EmailModule } from '../email/email.module';
import { OutboundCompletionReminder } from './outbound-completion-reminder.service';

@Module({
  imports: [OrderNumberModule, EmailModule],
  controllers: [OutboundController],
  providers: [OutboundService, OutboundCompletionReminder],
})
export class OutboundModule {}
