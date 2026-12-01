import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards, UsePipes, ValidationPipe } from '@nestjs/common';
import { IsEmail, IsIn, IsOptional, IsString, MinLength } from 'class-validator';
import { UserRole } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';
import { OrgMemberGuard } from '../auth/org-member.guard';
import { OrgUsersService } from './org-users.service';

class CreateOrgUserDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(6)
  password!: string;

  @IsOptional()
  @IsString()
  displayName?: string;

  @IsIn([UserRole.AGENT, UserRole.SALES_LEADER, UserRole.ORG_ADMIN])
  role!: UserRole;
}

class UpdateOrgUserDto {
  @IsOptional()
  @IsString()
  displayName?: string;

  @IsOptional()
  @IsIn([UserRole.AGENT, UserRole.SALES_LEADER, UserRole.ORG_ADMIN])
  role?: UserRole;
}

class ResetOrgUserPasswordDto {
  @IsString()
  @MinLength(6)
  newPassword!: string;
}

@Controller('org/users')
@UseGuards(JwtAuthGuard, OrgMemberGuard, RolesGuard)
export class OrgUsersController {
  constructor(private readonly orgUsers: OrgUsersService) {}

  @Get()
  @Roles(UserRole.ORG_ADMIN, UserRole.SALES_LEADER)
  list(@CurrentUser() user: AuthUser, @Query('assignable') assignable?: string) {
    return this.orgUsers.list(user.organizationId!, assignable === 'true');
  }

  @Post()
  @Roles(UserRole.ORG_ADMIN)
  @UsePipes(new ValidationPipe({ whitelist: true }))
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateOrgUserDto) {
    return this.orgUsers.create(user.organizationId!, {
      email: dto.email,
      password: dto.password,
      displayName: dto.displayName,
      role: dto.role,
    });
  }

  @Patch(':id/deactivate')
  @Roles(UserRole.ORG_ADMIN)
  deactivate(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.orgUsers.deactivate(user.organizationId!, id, user.userId);
  }

  @Patch(':id/reactivate')
  @Roles(UserRole.ORG_ADMIN)
  reactivate(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.orgUsers.reactivate(user.organizationId!, id);
  }

  @Patch(':id/password')
  @Roles(UserRole.ORG_ADMIN)
  @UsePipes(new ValidationPipe({ whitelist: true }))
  resetPassword(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: ResetOrgUserPasswordDto,
  ) {
    return this.orgUsers.resetPassword(user.organizationId!, id, dto.newPassword);
  }

  @Patch(':id')
  @Roles(UserRole.ORG_ADMIN)
  @UsePipes(new ValidationPipe({ whitelist: true }))
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateOrgUserDto,
  ) {
    return this.orgUsers.update(user.organizationId!, id, user.userId, {
      displayName: dto.displayName,
      role: dto.role,
    });
  }
}
