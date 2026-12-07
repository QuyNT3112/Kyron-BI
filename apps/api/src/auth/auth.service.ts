import { Injectable, UnauthorizedException, ConflictException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { User, Organization, Workspace, Project } from '../entities/all.entities';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User) private usersRepo: Repository<User>,
    @InjectRepository(Organization) private orgsRepo: Repository<Organization>,
    @InjectRepository(Workspace) private wsRepo: Repository<Workspace>,
    @InjectRepository(Project) private projRepo: Repository<Project>,
    private jwtService: JwtService,
  ) {}

  async register(email: string, password: string, name: string, orgName?: string) {
    const existing = await this.usersRepo.findOne({ where: { email } });
    if (existing) {
      throw new ConflictException('Email already registered');
    }

    let org = await this.orgsRepo.findOne({ where: { name: orgName || 'KYRON Default Org' } });
    if (!org) {
      org = await this.orgsRepo.save(this.orgsRepo.create({ name: orgName || 'KYRON Default Org' }));
    }

    const count = await this.usersRepo.count();
    const role = count === 0 ? 'admin' : 'analyst';
    const passwordHash = await bcrypt.hash(password, 10);

    const user = await this.usersRepo.save(
      this.usersRepo.create({
        email,
        name,
        passwordHash,
        role,
        organizationId: org.id,
      }),
    );

    // Create default workspace & starter project for new user
    const ws = await this.wsRepo.save(
      this.wsRepo.create({
        name: `${name}'s Workspace`,
        description: 'Personal analytics workspace',
        organizationId: org.id,
        ownerId: user.id,
      }),
    );

    await this.projRepo.save(
      this.projRepo.create({
        name: 'Starter Analytics Project',
        description: 'Default project for datasets, semantic models, and dashboards',
        workspaceId: ws.id,
        ownerId: user.id,
      }),
    );

    return this.buildAuthResponse(user);
  }

  async login(email: string, password: string) {
    const user = await this.usersRepo.findOne({ where: { email } });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid email or password');
    }
    return this.buildAuthResponse(user);
  }

  private buildAuthResponse(user: User) {
    const payload = {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      organizationId: user.organizationId,
    };
    return {
      accessToken: this.jwtService.sign(payload),
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        organizationId: user.organizationId,
      },
    };
  }
}
