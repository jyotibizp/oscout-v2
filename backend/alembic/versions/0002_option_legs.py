"""option legs (#1 / #25)

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-11
"""
from alembic import op
import sqlalchemy as sa
import app.db.session


revision = '0002'
down_revision = '0001'
branch_labels = None
depends_on = None


def upgrade() -> None:
    dt = app.db.session.UTCDateTime(timezone=True)
    op.create_table('option_legs',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('setup_id', sa.Integer(), nullable=False),
    sa.Column('signal_symbol', sa.String(length=16), nullable=False),
    sa.Column('option_symbol', sa.String(length=16), nullable=False),
    sa.Column('option_type', sa.String(length=2), nullable=False),
    sa.Column('strike', sa.Float(), nullable=False),
    sa.Column('expiry', sa.Date(), nullable=False),
    sa.Column('dte', sa.Integer(), nullable=False),
    sa.Column('tradingsymbol', sa.String(length=48), nullable=True),
    sa.Column('source', sa.String(length=8), nullable=False),
    sa.Column('iv', sa.Float(), nullable=False),
    sa.Column('delta', sa.Float(), nullable=False),
    sa.Column('lot_size', sa.Integer(), nullable=False),
    sa.Column('cost', sa.Float(), nullable=False),
    sa.Column('status', sa.String(length=8), nullable=False),
    sa.Column('entry_ts', dt, nullable=False),
    sa.Column('underlying_entry', sa.Float(), nullable=False),
    sa.Column('entry_premium', sa.Float(), nullable=False),
    sa.Column('stop_premium', sa.Float(), nullable=True),
    sa.Column('target_premium', sa.Float(), nullable=True),
    sa.Column('exit_ts', dt, nullable=True),
    sa.Column('underlying_exit', sa.Float(), nullable=True),
    sa.Column('exit_premium', sa.Float(), nullable=True),
    sa.Column('exit_source', sa.String(length=8), nullable=True),
    sa.Column('pnl_points', sa.Float(), nullable=True),
    sa.Column('pnl_rupees', sa.Float(), nullable=True),
    sa.Column('option_r', sa.Float(), nullable=True),
    sa.Column('created_at', dt, server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.Column('updated_at', dt, server_default=sa.text('(CURRENT_TIMESTAMP)'), nullable=False),
    sa.ForeignKeyConstraint(['setup_id'], ['signal_setups.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('setup_id')
    )


def downgrade() -> None:
    op.drop_table('option_legs')
