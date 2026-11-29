using PGPM.Config;
using PGPM.Sharing;
using PGPM.Sync;

namespace PGPM.Initiatives;

/// <summary>
/// <c>initiative_forms</c> (doc 20 §6.9) [S, ro]: every user receives every form, as the other configuration – the device offers
/// those available to its user (<c>initiative_form_groups</c>). Forms hold names of Normal sections' fields and of groups only.
/// </summary>
public sealed class InitiativeFormsTable() : ConfigTable<InitiativeFormEntity>("initiative_forms")
{
    protected override InitiativeFormEntity Create() => new();
}

/// <summary><c>initiative_form_fields</c>: a form's fields, those the user may see (a form only has fields everybody sees).</summary>
public sealed class InitiativeFormFieldsTable() : ConfigTable<InitiativeFormFieldEntity>("initiative_form_fields")
{
    public override IReadOnlyList<ParentRef> Parents { get; } =
        [new("initiative_forms", "formId", DeletedWithParent: true), new("field_definitions", "fieldId", DeletedWithParent: true)];

    protected override InitiativeFormFieldEntity Create() => new();

    public override IQueryable<InitiativeFormFieldEntity> Visible(IQueryable<InitiativeFormFieldEntity> rows, Viewer viewer, AccessService access)
    {
        var fields = access.VisibleFields(access.Db.FieldDefinitions, viewer);
        return rows.Where(f => fields.Any(x => x.Id == f.FieldId));
    }
}

/// <summary><c>initiative_form_shares</c>: where a form's initiatives go (<i>Goes to</i>).</summary>
public sealed class InitiativeFormSharesTable() : ConfigTable<InitiativeFormShareEntity>("initiative_form_shares")
{
    public override IReadOnlyList<ParentRef> Parents { get; } =
        [new("initiative_forms", "formId", DeletedWithParent: true), new("groups", "groupId", DeletedWithParent: true)];

    protected override InitiativeFormShareEntity Create() => new();
}

/// <summary><c>initiative_form_groups</c>: who may submit with a form (<i>Available to</i>); none: everyone with the right.</summary>
public sealed class InitiativeFormGroupsTable() : ConfigTable<InitiativeFormGroupEntity>("initiative_form_groups")
{
    public override IReadOnlyList<ParentRef> Parents { get; } =
        [new("initiative_forms", "formId", DeletedWithParent: true), new("groups", "groupId", DeletedWithParent: true)];

    protected override InitiativeFormGroupEntity Create() => new();
}
