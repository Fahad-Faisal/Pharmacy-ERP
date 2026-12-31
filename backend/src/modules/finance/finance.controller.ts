import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor, ReqContext } from '../../common/context/request-context';
import type { ActorPrincipal, RequestContext } from '../../common/context/request-context';
import { Idempotent, RequirePermissions } from '../../common/decorators/auth.decorators';
import {
  CreateAccountDto,
  CreateFiscalPeriodDto,
  CreateOperationalExpenseDto,
  PostJournalEntryDto,
  ReverseJournalDto,
  UpdateAccountDto,
  UpdateOperationalExpenseDto,
} from './dto/finance.dto';
import { FinanceService } from './finance.service';

@ApiTags('Finance & Accounting')
@ApiBearerAuth()
@Controller('finance')
export class FinanceController {
  constructor(private readonly financeService: FinanceService) {}

  @Post('accounts')
  @RequirePermissions('finance:coa:manage')
  @ApiOperation({ summary: 'Create a Chart of Accounts ledger account' })
  createAccount(@ReqContext() ctx: RequestContext, @Body() dto: CreateAccountDto) {
    return this.financeService.createAccount(ctx, dto);
  }

  @Get('accounts')
  @RequirePermissions('finance:read')
  @ApiOperation({ summary: 'List Chart of Accounts' })
  listAccounts() {
    return this.financeService.listAccounts();
  }

  @Patch('accounts/:id')
  @RequirePermissions('finance:coa:manage')
  @ApiOperation({ summary: 'Update a Chart of Accounts ledger account' })
  updateAccount(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAccountDto,
  ) {
    return this.financeService.updateAccount(ctx, id, dto);
  }

  @Delete('accounts/:id')
  @RequirePermissions('finance:coa:manage')
  @ApiOperation({
    summary: 'Soft-deactivate a Chart of Accounts ledger account (blocks with 409 if posted journal lines exist)',
  })
  deactivateAccount(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.financeService.deactivateAccount(ctx, id);
  }

  @Get('fiscal-periods')
  @RequirePermissions('finance:read')
  @ApiOperation({ summary: 'List accounting fiscal periods' })
  listPeriods() {
    return this.financeService.listFiscalPeriods();
  }

  @Post('fiscal-periods')
  @RequirePermissions('finance:periods:manage')
  @ApiOperation({ summary: 'Create an accounting fiscal period' })
  createPeriod(@ReqContext() ctx: RequestContext, @Body() dto: CreateFiscalPeriodDto) {
    return this.financeService.createFiscalPeriod(ctx, dto);
  }

  @Post('fiscal-periods/:id/close')
  @RequirePermissions('finance:periods:manage')
  @ApiOperation({ summary: 'Close a fiscal period (blocks further postings)' })
  closePeriod(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.financeService.closeFiscalPeriod(ctx, id);
  }

  @Get('journals')
  @RequirePermissions('finance:read')
  @ApiOperation({ summary: 'List posted and reversed double-entry accounting journals' })
  listJournals() {
    return this.financeService.listJournals();
  }

  @Get('journals/:id')
  @RequirePermissions('finance:read')
  @ApiOperation({ summary: 'Get double-entry journal detail with itemized lines' })
  getJournal(@Param('id', ParseUUIDPipe) id: string) {
    return this.financeService.getJournalById(id);
  }

  @Get('expenses')
  @RequirePermissions('finance:read')
  @ApiOperation({ summary: 'List operational expenses within authorized organization scope' })
  listExpenses(@CurrentActor() actor: ActorPrincipal) {
    return this.financeService.listOperationalExpenses(actor);
  }

  @Post('expenses')
  @RequirePermissions('finance:journal:post')
  @ApiOperation({ summary: 'Create a draft operational expense' })
  createExpense(@ReqContext() ctx: RequestContext, @Body() dto: CreateOperationalExpenseDto) {
    return this.financeService.createOperationalExpense(ctx, dto);
  }

  @Patch('expenses/:id')
  @RequirePermissions('finance:journal:post')
  @ApiOperation({ summary: 'Update or approve/pay an operational expense' })
  updateExpense(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOperationalExpenseDto,
  ) {
    return this.financeService.updateOperationalExpense(ctx, id, dto);
  }

  @Delete('expenses/:id')
  @RequirePermissions('finance:journal:post')
  @ApiOperation({ summary: 'Cancel an unposted operational expense (409 if POSTED or PAID)' })
  deleteExpense(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.financeService.cancelOperationalExpense(ctx, id);
  }

  @Post('journals')
  @Idempotent()
  @RequirePermissions('finance:journal:post')
  @ApiOperation({ summary: 'Post an immutable balanced double-entry journal entry' })
  postJournal(@ReqContext() ctx: RequestContext, @Body() dto: PostJournalEntryDto) {
    return this.financeService.postJournalEntry(ctx.actor.userId, dto, ctx.correlationId);
  }

  @Post('journals/:id/reverse')
  @RequirePermissions('finance:journal:post')
  @ApiOperation({ summary: 'Create an equal-and-opposite reversal entry for a posted journal' })
  reverseJournal(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReverseJournalDto,
  ) {
    return this.financeService.reverseJournalEntry(ctx, id, dto);
  }

  @Get('reports/trial-balance')
  @RequirePermissions('finance:read')
  @ApiOperation({ summary: 'Generate Trial Balance report in BDT' })
  trialBalance() {
    return this.financeService.getTrialBalance();
  }

  @Get('reports/profit-and-loss')
  @RequirePermissions('finance:read')
  @ApiOperation({ summary: 'Generate Profit & Loss statement in BDT' })
  profitAndLoss() {
    return this.financeService.getProfitAndLoss();
  }

  @Get('reports/balance-sheet')
  @RequirePermissions('finance:read')
  @ApiOperation({ summary: 'Generate Balance Sheet report in BDT' })
  balanceSheet() {
    return this.financeService.getBalanceSheet();
  }
}
